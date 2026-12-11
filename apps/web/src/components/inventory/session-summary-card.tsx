import { useMemo } from 'react'
import { CheckCircle2 } from 'lucide-react'

interface SummaryEntry {
  question: string | null
  answer: string
}

function cleanTextFragment(raw: string): string {
  const withoutTools = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/```[\s\S]*$/g, ' ')
  const lines = withoutTools
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        line !== '...' &&
        line !== '…' &&
        !/^\|?[\s:-]+\|[\s|:-]*$/.test(line) &&
        !line.startsWith('|'),
    )
  return lines
    .join(' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function isErrorLine(text: string): boolean {
  return /\b(?:layanan\s+ai\b.*\bgangguan|gangguan\s+(?:sistem|koneksi)|coba\s+lagi\s+nanti)\b/i.test(
    text,
  )
}

function parseSessionSummary(summary: string): SummaryEntry[] {
  const trimmed = summary.trim()
  if (!trimmed) return []

  // Format lama: blok "Mitra: ... | Asisten: ..."
  if (/\b(?:Mitra|Admin):\s*/i.test(trimmed) && /\|\s*Asisten:\s*/i.test(trimmed)) {
    const chunks = trimmed.split(/(?=(?:^|\n)(?:Mitra|Admin):\s*)/i)
    const entries: SummaryEntry[] = []
    const seen = new Set<string>()
    for (const chunk of chunks) {
      const match = /^(?:Mitra|Admin):\s*([\s\S]*?)\s*\|\s*Asisten:\s*([\s\S]*)$/i.exec(
        chunk.trim(),
      )
      if (!match) continue
      const question = cleanTextFragment(match[1])
      const answer = cleanTextFragment(match[2])
      if (!question || !answer || isErrorLine(answer)) continue
      const key = `${question.toLowerCase()}::${answer.slice(0, 40).toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({ question, answer })
    }
    if (entries.length > 0) return entries
  }

  // Format baru: "- <Topik>\n  <Ringkasan jawaban>"
  if (trimmed.startsWith('- ')) {
    const blocks = trimmed.split(/\n(?=- )/)
    const entries: SummaryEntry[] = []
    for (const block of blocks) {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      if (lines.length === 0) continue
      const question = cleanTextFragment(lines[0].replace(/^-\s*/, ''))
      const answer = cleanTextFragment(lines.slice(1).join(' '))
      if (!question) continue
      if (answer && isErrorLine(answer)) continue
      entries.push({ question, answer })
    }
    if (entries.length > 0) return entries
  }

  const cleaned = cleanTextFragment(trimmed)
  return cleaned ? [{ question: null, answer: cleaned }] : []
}

export function SessionSummaryCard({
  title = 'Ringkasan kesimpulan sesi',
  summary,
}: {
  title?: string
  summary: string
}) {
  const entries = useMemo(() => parseSessionSummary(summary), [summary])
  if (entries.length === 0) return null

  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="size-4 shrink-0 text-[var(--success)]" aria-hidden="true" />
          <h4 className="text-[13.5px] leading-5 font-semibold text-[var(--ink)]">{title}</h4>
        </div>
        {entries.length > 1 ? (
          <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)] tabular-nums">
            {entries.length} poin
          </span>
        ) : null}
      </div>

      <ul className="mt-3 space-y-2.5">
        {entries.map((entry, index) => (
          <li
            key={`${entry.question ?? 'summary'}-${index}`}
            className="rounded-xl border border-[var(--border)]/80 bg-[var(--surface-muted)]/35 px-3.5 py-2.5"
          >
            {entry.question ? (
              <p className="text-[13px] leading-5 font-semibold text-[var(--ink)]">
                {entry.question}
              </p>
            ) : null}
            {entry.answer ? (
              <p
                className={`${
                  entry.question ? 'mt-1' : ''
                } text-[12.5px] leading-relaxed text-[var(--ink-muted)]`}
              >
                {entry.answer}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
