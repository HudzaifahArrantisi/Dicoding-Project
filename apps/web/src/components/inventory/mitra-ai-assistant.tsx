import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Loader2, MessageCircle, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react'
import {
  ChatToolChart,
  ChatToolCsvExport,
  ChatToolFlowDiagram,
  ChatToolKpiCards,
  ChatToolOrderCard,
  ChatToolPdfExport,
  ChatToolQuickNav,
  ChatToolRestockDraft,
  ChatToolStockReportDraft,
  CopyButton,
  type ChartToolData,
  type CsvExportData,
  type FlowDiagramData,
  type KpiCardsData,
  type OrderCardData,
  type QuickNavAction,
  type QuickNavData,
  type RestockDraftData,
  type StockReportDraftData,
} from '@/components/inventory/chat-tools'
import type { PdfExportData } from '@/lib/pdf/sales-report-pdf'
import {
  askMitraAssistant,
  AssistantQuotaError,
  clearMitraAssistantHistory,
  endMitraAssistantSession,
  getMitraAiModels,
  getMitraAssistantHistoryWithQuota,
  getMitraChatQuota,
  rateMitraAssistantAnswer,
  type AssistantQuotaStatus,
  type LlmModelCatalog,
  type MitraAssistantReply,
  type MitraTour,
} from '@/lib/api/assistant'
import { ChatQuotaBar } from '@/components/inventory/chat-quota-bar'
import { ChatModelSelector } from '@/components/inventory/chat-model-selector'

type ChatMessage = { id: number; author: 'mitra' | 'assistant'; text: string; source?: 'llm' | 'fallback'; tour?: MitraTour; tourLabel?: string; interactionId?: string; feedback?: -1 | 1 | null }

function cleanLatexFormula(formula: string): string {
  let res = formula
  for (let i = 0; i < 5; i++) {
    const next = res.replace(/\\(?:text|mathbf|mathrm|mathit|textbf|bm)\{([^{}]+)\}/g, '$1')
    if (next === res) break
    res = next
  }
  return res
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\approx/g, '≈')
    .replace(/\\leq/g, '≤')
    .replace(/\\geq/g, '≥')
    .replace(/\\neq/g, '≠')
    .replace(/\\cdot/g, '•')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanLatexMath(text: string): string {
  if (!text.includes('$')) return text
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, f: string) => `**${cleanLatexFormula(f)}**`)
    .replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_, prefix: string, f: string) => `${prefix}**${cleanLatexFormula(f)}**`)
}

function inlineText(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={index} className="rounded bg-ink-900/8 px-1 py-0.5 font-mono text-xs">{part.slice(1, -1)}</code>
    }
    if (part.startsWith('***') && part.endsWith('***')) {
      return <strong key={index} className="font-semibold text-ink-950"><em>{part.slice(3, -3)}</em></strong>
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index} className="font-semibold text-ink-950">{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={index}>{part.slice(1, -1)}</em>
    }
    return part
  })
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = parseTableRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell))
}

function parseMermaidDiagram(source: string):
  | { kind: 'chart'; data: ChartToolData }
  | { kind: 'flow'; data: FlowDiagramData }
  | null {
  const lines = source.split('\n').map((line) => line.trim()).filter(Boolean)
  const first = lines[0] ?? ''

  if (/^pie\b/i.test(first)) {
    const title = first.replace(/^pie\s+(?:showData\s+)?title\s*/i, '').trim() || 'Diagram Pie'
    const data = lines.slice(1).flatMap((line) => {
      const item = /^\s*(?:"([^"]+)"|'([^']+)'|([^:]+))\s*:\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line)
      const value = item ? Number(item[4]) : NaN
      const label = item?.[1] ?? item?.[2] ?? item?.[3]?.trim()
      return item && label && Number.isFinite(value) && value >= 0 ? [{ label, value }] : []
    })
    return data.length ? { kind: 'chart', data: { type: 'pie', title, data } } : null
  }

  if (/^sequenceDiagram\b/i.test(first)) {
    const participants = new Map<string, string>()
    for (const line of lines.slice(1)) {
      const actor = /^(?:participant|actor)\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?$/i.exec(line)
      if (actor) participants.set(actor[1], actor[2] ? actor[2].trim() : actor[1])
    }
    const edges = lines.slice(1).flatMap((line) => {
      const message = /^([A-Za-z0-9_]+)\s*(?:-->>|->>|-->|->|--x|-x|--\)|-\))\s*([A-Za-z0-9_]+)\s*(?::\s*(.*))?$/.exec(line)
      if (!message) return []
      return [{
        from: participants.get(message[1]) ?? message[1],
        to: participants.get(message[2]) ?? message[2],
        ...(message[3] ? { label: message[3].trim() } : {}),
      }]
    })
    return edges.length ? { kind: 'flow', data: { title: 'Diagram Urutan Interaksi', direction: 'LR', edges } } : null
  }

  const flowHeader = /^(?:flowchart|graph)\s+(LR|RL|TB|TD|BT)\b/i.exec(first)
  if (!flowHeader) return null
  const direction = flowHeader[1].toUpperCase() as FlowDiagramData['direction']
  const readNode = (sourceNode: string): string | null => {
    const node = /^\s*[A-Za-z0-9_]+\s*(?:\(\(([^)]+)\)\)|\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?\s*$/.exec(sourceNode)
    return node ? (node[1] || node[2] || node[3] || node[4] || sourceNode).trim() : null
  }
  const edges = lines.slice(1).flatMap((line) => {
    const edge = /^\s*(.+?)\s*(-->|---|==>|-\.->)(?:\|([^|]+)\|)?\s*(.+?)\s*$/.exec(line)
    if (!edge) return []
    const from = readNode(edge[1])
    const to = readNode(edge[4])
    return from && to ? [{ from, to, ...(edge[3] ? { label: edge[3].trim() } : {}) }] : []
  })
  return edges.length ? { kind: 'flow', data: { title: 'Diagram Alur', direction, edges } } : null
}

function tryParseToolJson<T = Record<string, unknown>>(raw: string): T | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{')) return null

  const clean = (input: string) => input.replace(/,\s*([}\]])/g, '$1')
  for (const candidate of [trimmed, clean(trimmed)]) {
    try {
      const parsed: unknown = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as T
      }
    } catch {
      // Lanjut ke perbaikan JSON terpotong
    }
  }

  // Perbaiki JSON yang terpotong di tengah (misal karena batas max_tokens)
  const stack: string[] = []
  let inString = false
  let escaped = false
  let lastSafeBoundary = -1

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\' && inString) {
      escaped = true
      continue
    }
    if (ch === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (ch === '{' || ch === '[') {
      stack.push(ch)
    } else if (ch === '}' || ch === ']') {
      stack.pop()
      lastSafeBoundary = i + 1
    } else if (ch === ',') {
      lastSafeBoundary = i
    }
  }

  if (lastSafeBoundary <= 0) return null
  const prefix = clean(trimmed.slice(0, lastSafeBoundary).replace(/,\s*$/, ''))
  const remainingStack: string[] = []
  inString = false
  escaped = false
  for (const ch of prefix) {
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\' && inString) {
      escaped = true
      continue
    }
    if (ch === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (ch === '{') remainingStack.push('}')
    else if (ch === '[') remainingStack.push(']')
    else if (ch === '}' || ch === ']') remainingStack.pop()
  }
  const repaired = `${prefix}${remainingStack.reverse().join('')}`
  try {
    const parsed: unknown = JSON.parse(repaired)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as T
    }
  } catch {
    return null
  }
  return null
}

function isPdfExportPayload(obj: unknown): obj is PdfExportData {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false
  const rec = obj as Record<string, unknown>
  const hasDocIdentity =
    typeof rec.doc_type === 'string' ||
    typeof rec.file_name === 'string' ||
    Boolean(rec.summary_metrics && typeof rec.summary_metrics === 'object')
  const hasBody = typeof rec.title === 'string' || Array.isArray(rec.items)
  return hasDocIdentity && hasBody
}

function isChartToolPayload(obj: unknown): obj is ChartToolData {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false
  const rec = obj as Record<string, unknown>
  return (
    (rec.type === 'bar' || rec.type === 'line' || rec.type === 'pie') &&
    Array.isArray(rec.data)
  )
}

function isCsvExportPayload(obj: unknown): obj is CsvExportData {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false
  const rec = obj as Record<string, unknown>
  return Array.isArray(rec.headers) && Array.isArray(rec.rows)
}

export function AssistantMessageText({
  text,
  onQuickNav,
  onApplyRestockDraft,
}: {
  text: string
  onQuickNav?: (action: QuickNavAction) => void
  onApplyRestockDraft?: (draft: RestockDraftData) => void
}) {
  const blocks: Array<{
    kind:
      | 'paragraph'
      | 'bullets'
      | 'numbered'
      | 'heading'
      | 'table'
      | 'code'
      | 'tool_chart'
      | 'tool_pdf'
      | 'tool_csv'
      | 'tool_quick_nav'
      | 'tool_restock_draft'
      | 'tool_stock_report_draft'
      | 'tool_kpi_cards'
      | 'tool_order_card'
    lines: string[]
  }> = []
  let inCodeBlock = false
  let startNewBlock = false
  for (const rawLine of cleanLatexMath(text).split('\n')) {
    const line = rawLine.trim()
    if (line.startsWith('```')) {
      if (!inCodeBlock) {
        const tag = line.slice(3).trim().toLowerCase()
        if (tag.startsWith('tool:chart') || tag.startsWith('chart:')) {
          blocks.push({ kind: 'tool_chart', lines: [] })
        } else if (
          tag.startsWith('tool:pdf_export') ||
          tag === 'tool:pdf' ||
          tag === 'pdf_export' ||
          tag === 'daisuki_pdf' ||
          tag === 'pdf'
        ) {
          blocks.push({ kind: 'tool_pdf', lines: [] })
        } else if (tag.startsWith('tool:csv_export') || tag === 'tool:csv' || tag === 'csv_export') {
          blocks.push({ kind: 'tool_csv', lines: [] })
        } else if (tag.startsWith('tool:quick_nav') || tag === 'quick_nav') {
          blocks.push({ kind: 'tool_quick_nav', lines: [] })
        } else if (tag.startsWith('tool:restock_draft') || tag === 'restock_draft') {
          blocks.push({ kind: 'tool_restock_draft', lines: [] })
        } else if (tag.startsWith('tool:stock_report_draft') || tag === 'stock_report_draft') {
          blocks.push({ kind: 'tool_stock_report_draft', lines: [] })
        } else if (tag.startsWith('tool:kpi_cards') || tag === 'kpi_cards') {
          blocks.push({ kind: 'tool_kpi_cards', lines: [] })
        } else if (tag.startsWith('tool:order_card') || tag === 'order_card') {
          blocks.push({ kind: 'tool_order_card', lines: [] })
        } else {
          blocks.push({ kind: 'code', lines: [] })
        }
      }
      inCodeBlock = !inCodeBlock
      startNewBlock = true
      continue
    }
    if (inCodeBlock) {
      blocks.at(-1)?.lines.push(rawLine)
      continue
    }
    if (!line || /^-{3,}$/.test(line)) {
      startNewBlock = true
      continue
    }
    if (line.startsWith('|') && line.endsWith('|') && line.includes('|', 1)) {
      const previous = blocks.at(-1)
      if (previous?.kind === 'table' && !startNewBlock) previous.lines.push(line)
      else blocks.push({ kind: 'table', lines: [line] })
      startNewBlock = false
      continue
    }
    const heading = /^#{1,4}\s+(.+)$/.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', lines: [heading[1]] })
      startNewBlock = false
      continue
    }
    const bullet = /^[-*•]\s+(.+)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line)
    const kind = bullet ? 'bullets' : numbered ? 'numbered' : 'paragraph'
    const content = bullet?.[1] ?? numbered?.[1] ?? line
    const previous = blocks.at(-1)
    if (previous?.kind === kind && !startNewBlock) previous.lines.push(content)
    else blocks.push({ kind, lines: [content] })
    startNewBlock = false
  }
  return <div className="min-w-0 max-w-full space-y-2.5 break-words [overflow-wrap:anywhere]">
    {blocks.map((block, index) => {
      if (block.kind === 'heading') {
        return <h3 key={index} className="font-display text-sm font-bold text-ink-950 pt-1">{inlineText(block.lines[0])}</h3>
      }
      if (block.kind === 'code') {
        const codeText = block.lines.join('\n')
        const diagram = parseMermaidDiagram(codeText)
        if (diagram?.kind === 'chart') return <ChatToolChart key={index} data={diagram.data} />
        if (diagram?.kind === 'flow') return <ChatToolFlowDiagram key={index} data={diagram.data} />
        const parsedJson = tryParseToolJson<unknown>(codeText)
        if (isPdfExportPayload(parsedJson)) {
          return <ChatToolPdfExport key={index} data={parsedJson} />
        }
        if (isChartToolPayload(parsedJson)) {
          return <ChatToolChart key={index} data={parsedJson} />
        }
        if (isCsvExportPayload(parsedJson)) {
          return <ChatToolCsvExport key={index} data={parsedJson} />
        }
        return (
          <div key={index} className="my-2.5 max-w-full overflow-hidden rounded-xl border border-line bg-ink-950 shadow-xs">
            <div className="flex items-center justify-between border-b border-ink-800 bg-ink-900/90 px-3.5 py-1.5 text-[11px] text-ink-300">
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-400">Kode / Output</span>
              <CopyButton
                text={codeText}
                label="Salin Kode"
                className="inline-flex min-h-[26px] items-center gap-1 rounded-md border border-ink-700/60 bg-ink-800/80 px-2 py-0.5 text-[10px] font-medium text-ink-200 transition-colors hover:bg-ink-700 hover:text-white focus-visible:outline-2 focus-visible:outline-ink-400"
              />
            </div>
            <pre className="w-full max-w-full overflow-x-auto p-3.5 text-xs font-mono leading-relaxed text-ink-50">
              <code>{codeText}</code>
            </pre>
          </div>
        )
      }
      if (block.kind === 'tool_chart') {
        const json = tryParseToolJson<ChartToolData>(block.lines.join('\n'))
        if (json) {
          return <ChatToolChart key={index} data={json} />
        }
        return <pre key={index} className="w-full max-w-full overflow-x-auto rounded-lg bg-ink-900 p-3 text-xs leading-relaxed text-white"><code>{block.lines.join('\n')}</code></pre>
      }
      if (block.kind === 'tool_pdf') {
        const json = tryParseToolJson<PdfExportData>(block.lines.join('\n'))
        if (json) {
          return <ChatToolPdfExport key={index} data={json} />
        }
        return <pre key={index} className="w-full max-w-full overflow-x-auto rounded-lg bg-ink-900 p-3 text-xs leading-relaxed text-white"><code>{block.lines.join('\n')}</code></pre>
      }
      if (block.kind === 'tool_csv') {
        const json = tryParseToolJson<CsvExportData>(block.lines.join('\n'))
        if (json && Array.isArray(json.headers) && Array.isArray(json.rows)) {
          return <ChatToolCsvExport key={index} data={json} />
        }
        return <pre key={index} className="w-full max-w-full overflow-x-auto rounded-lg bg-ink-900 p-3 text-xs leading-relaxed text-white"><code>{block.lines.join('\n')}</code></pre>
      }
      if (block.kind === 'tool_quick_nav') {
        const json = tryParseToolJson<QuickNavData>(block.lines.join('\n'))
        if (json && Array.isArray(json.actions)) {
          return <ChatToolQuickNav key={index} data={json} onQuickNav={onQuickNav} />
        }
        return null
      }
      if (block.kind === 'tool_restock_draft') {
        const json = tryParseToolJson<RestockDraftData>(block.lines.join('\n'))
        if (json && Array.isArray(json.items)) {
          return <ChatToolRestockDraft key={index} data={json} onApplyRestockDraft={onApplyRestockDraft} />
        }
        return null
      }
      if (block.kind === 'tool_stock_report_draft') {
        const json = tryParseToolJson<StockReportDraftData>(block.lines.join('\n'))
        if (json && Array.isArray(json.items)) {
          return <ChatToolStockReportDraft key={index} data={json} />
        }
        return null
      }
      if (block.kind === 'tool_kpi_cards') {
        const json = tryParseToolJson<KpiCardsData>(block.lines.join('\n'))
        if (json && Array.isArray(json.items)) {
          return <ChatToolKpiCards key={index} data={json} />
        }
        return null
      }
      if (block.kind === 'tool_order_card') {
        const json = tryParseToolJson<OrderCardData>(block.lines.join('\n'))
        if (json && typeof json.order_no === 'string') {
          return <ChatToolOrderCard key={index} data={json} />
        }
        return null
      }
      if (block.kind === 'table') {
        const rows = block.lines.filter((line) => !isTableSeparator(line)).map(parseTableRow)
        if (rows.length === 0) return null
        const [header, ...body] = rows
        return (
          <div key={index} className="my-3 max-w-full">
            <div role="region" aria-label="Tabel jawaban" tabIndex={0} className="max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-line bg-surface shadow-xs shadow-2xs focus-visible:outline-2 focus-visible:outline-ink-900">
              <table className={`w-full border-collapse text-left text-xs tabular-nums ${header.length >= 3 ? 'min-w-[440px]' : ''}`}>
              <thead>
                <tr className="border-b border-line bg-surface/90 text-ink-950">
                  {header.map((cell, cellIdx) => (
                    <th key={cellIdx} className="px-3.5 py-2.5 font-bold tracking-tight">{inlineText(cell)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {body.map((row, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-paper/70 transition-colors">
                    {row.map((cell, cellIdx) => (
                      <td key={cellIdx} className="px-3.5 py-2.5 align-top text-ink-800">{inlineText(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
            {header.length >= 3 ? <p className="mt-1 text-[11px] text-muted sm:hidden">Geser tabel untuk melihat kolom lainnya.</p> : null}
          </div>
        )
      }
      if (block.kind === 'paragraph') {
        return <p key={index}>{block.lines.map((line, lineIndex) => <span key={lineIndex}>{lineIndex ? <br /> : null}{inlineText(line)}</span>)}</p>
      }
      if (block.kind === 'bullets') {
        return <ul key={index} className="list-disc space-y-1 pl-5">{block.lines.map((line, lineIndex) => <li key={lineIndex}>{inlineText(line)}</li>)}</ul>
      }
      return <ol key={index} className="list-decimal space-y-1 pl-5">{block.lines.map((line, lineIndex) => <li key={lineIndex}>{inlineText(line)}</li>)}</ol>
    })}
  </div>
}

const initialReplies = [
  'Bagaimana cara restock barang?',
  'Bagaimana cara lapor stok harian?',
  'Bagaimana cara konfirmasi barang sampai (scan resi)?',
  'Bagaimana cara membaca status stok & log?',
  'Bagaimana cara melengkapi profil toko?',
]

const initialGreeting: ChatMessage = {
  id: 0,
  author: 'assistant',
  text: 'Halo! Saya bisa bantu soal stok, restock, penerimaan barang, riwayat, log, dan profil toko Daisuki. Pilih pertanyaan di bawah atau ketik sendiri.',
}

export function MitraAiAssistant({ onStartTour }: { onStartTour: (tour: MitraTour) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([initialGreeting])
  const [replies, setReplies] = useState(initialReplies)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showConfirmClear, setShowConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [ending, setEnding] = useState(false)
  const [quota, setQuota] = useState<AssistantQuotaStatus | null>(null)
  const nextId = useRef(1)
  const feedRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const sessionId = useRef(typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

  const hasMessages = messages.length > 1
  const quotaExhausted = Boolean(
    quota &&
      quota.remaining <= 0 &&
      quota.reset_at &&
      new Date(quota.reset_at).getTime() > Date.now(),
  )

  async function refreshQuota() {
    try {
      const latest = await getMitraChatQuota()
      setQuota(latest)
    } catch {
      // Abaikan jika gagal memuat ulang kuota sementara.
    }
  }

  async function handleClearChat() {
    setClearing(true)
    setError('')
    try {
      await clearMitraAssistantHistory()
      nextId.current = 1
      setMessages([initialGreeting])
      setReplies(initialReplies)
      setShowConfirmClear(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus percakapan. Coba lagi.')
    } finally {
      setClearing(false)
    }
  }

  async function handleEndChat() {
    if (busy || ending || clearing) return
    if (!hasMessages) {
      setOpen(false)
      return
    }
    setEnding(true)
    setError('')
    try {
      await endMitraAssistantSession(sessionId.current)
      sessionId.current = crypto.randomUUID()
      nextId.current = 1
      setMessages([initialGreeting])
      setReplies(initialReplies)
      setShowConfirmClear(false)
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sesi belum bisa diakhiri. Coba lagi.')
    } finally {
      setEnding(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void getMitraAssistantHistoryWithQuota(sessionId.current).then((response) => {
      if (cancelled) return
      if (response.quota) {
        setQuota(response.quota)
      } else {
        void refreshQuota()
      }
      const restored = response.data.flatMap((item) => [
        { id: nextId.current++, author: 'mitra' as const, text: item.message },
        { id: nextId.current++, author: 'assistant' as const, text: item.reply, source: item.source, tour: item.intent ?? undefined, interactionId: item.id, feedback: item.feedback },
      ])
      setMessages((current) => current.length === 1 ? [...current, ...restored] : current)
    }).catch(() => {
      if (!cancelled) void refreshQuota()
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (open) inputRef.current?.focus()
    else triggerRef.current?.focus()
  }, [open])

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, busy])

  const [modelCatalog, setModelCatalog] = useState<LlmModelCatalog | null>(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [modelChoice, setModelChoice] = useState<string>(() => {
    try {
      return window.localStorage.getItem('daisuki_ai_model_choice') || 'auto:default'
    } catch {
      return 'auto:default'
    }
  })

  async function refreshModelCatalog(force = false) {
    setLoadingCatalog(true)
    try {
      const latest = await getMitraAiModels(force)
      setModelCatalog(latest)
    } catch {
      // Gunakan fallback catalog bawaan komponen
    } finally {
      setLoadingCatalog(false)
    }
  }

  useEffect(() => {
    if (!open || modelCatalog) return
    void refreshModelCatalog(false)
  }, [open, modelCatalog])

  function handleModelChoiceChange(selectedId: string) {
    setModelChoice(selectedId)
    try {
      window.localStorage.setItem('daisuki_ai_model_choice', selectedId)
    } catch {
      // Abaikan jika storage diblokir browser
    }
  }

  async function send(raw: string) {
    const text = raw.trim()
    if (!text || busy || quotaExhausted) return
    setDraft('')
    setError('')
    setMessages((current) => [...current, { id: nextId.current++, author: 'mitra', text }])
    setBusy(true)
    try {
      const result: MitraAssistantReply = await askMitraAssistant(text, sessionId.current, modelChoice)
      if (result.quota) {
        setQuota(result.quota)
      }
      setMessages((current) => [...current, {
        id: nextId.current++, author: 'assistant', text: result.reply, source: result.source,
        tour: result.suggestedTour, tourLabel: result.tourLabel,
        interactionId: result.interactionId,
      }])
      setReplies(result.quickReplies)
    } catch (reason) {
      if (reason instanceof AssistantQuotaError && reason.quota) {
        setQuota(reason.quota)
      }
      setError(reason instanceof Error ? reason.message : 'Jawaban belum bisa dimuat. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  async function rate(message: ChatMessage, rating: -1 | 1) {
    if (!message.interactionId) return
    const previous = message.feedback
    setMessages((current) => current.map((item) => item.id === message.id ? { ...item, feedback: rating } : item))
    try {
      await rateMitraAssistantAnswer(message.interactionId, rating, sessionId.current)
    } catch {
      setMessages((current) => current.map((item) => item.id === message.id ? { ...item, feedback: previous } : item))
      setError('Penilaian belum tersimpan. Coba lagi.')
    }
  }

  return (
    <div className="font-sans">
      {/* Tombol Pemicu Floating (Saat Chat Tertutup) */}
      {!open ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Buka asisten Daisuki"
          aria-expanded={false}
          aria-controls="mitra-ai-chat"
          className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-2.5 rounded-full border border-ink-700/80 bg-ink-950 px-4 py-3 text-white shadow-float transition-all hover:scale-105 hover:bg-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 md:bottom-6 md:right-6"
        >
          <span className="relative flex size-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-3 rounded-full bg-emerald-500" />
          </span>
          <MessageCircle className="size-5" aria-hidden="true" />
          <span className="font-display text-sm font-semibold tracking-wide">Tanya AI</span>
        </button>
      ) : null}

      {/* Backdrop Fokus Transparan (Menyorot Chatbot & Mengurangi Distraksi Halaman) */}
      {open ? (
        <div
          role="presentation"
          onClick={() => void handleEndChat()}
          className="fixed inset-0 z-40 bg-ink-950/20 backdrop-blur-[2px] transition-opacity animate-in fade-in-0 duration-200"
        />
      ) : null}

      {/* Jendela Chat Utama yang Bersih & Fokus */}
      {open ? (
        <section
          id="mitra-ai-chat"
          aria-label="Percakapan dengan asisten Daisuki"
          className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] top-16 z-50 flex flex-col overflow-hidden rounded-2xl border border-line/80 bg-surface shadow-2xl transition-all sm:inset-x-auto sm:top-auto sm:bottom-6 sm:right-6 sm:h-[min(82dvh,680px)] sm:w-[440px] md:bottom-6 md:right-6 animate-in zoom-in-95 duration-200"
        >
          {/* Header Chatbot Bersih */}
          <header className="flex items-center justify-between border-b border-line/70 bg-surface/95 px-4 py-3 backdrop-blur-md">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white p-0.5 shadow-2xs">
                <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="Logo" className="size-full object-contain" />
                <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-emerald-500" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate font-display text-base font-bold text-ink-900">
                    Daisuki AI Assistant
                  </h2>
                  <span className="hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 sm:inline border border-emerald-200/60">
                    Online
                  </span>
                </div>
                <p className="truncate text-xs text-muted">Asisten cerdas stok & pemesanan</p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {hasMessages ? (
                <button
                  type="button"
                  onClick={() => setShowConfirmClear(true)}
                  disabled={busy || clearing || ending}
                  aria-label="Hapus percakapan"
                  title="Hapus riwayat chat"
                  className="grid size-11 place-items-center rounded-lg text-muted hover:bg-rose-50 hover:text-rose-600 transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-rose-500"
                >
                  <Trash2 className="size-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleEndChat()}
                disabled={busy || ending || clearing}
                aria-label="Akhiri chat dan simpan konteks"
                title="Akhiri chat dan simpan konteks"
                className="grid size-11 place-items-center rounded-lg text-ink-600 hover:bg-ink-100 hover:text-ink-900 transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ink-700"
              >
                {ending ? <Loader2 className="size-5 animate-spin" /> : <X className="size-5" />}
              </button>
            </div>
          </header>

          {/* Status Kuota Chat Akun & Cooldown 5 Jam */}
          <ChatQuotaBar
            quota={quota}
            accountLabel="Akun Mitra"
            compact
            onCooldownExpired={() => void refreshQuota()}
          />

          {/* Konfirmasi Hapus Riwayat */}
          {showConfirmClear ? (
            <div className="border-b border-rose-100 bg-rose-50/95 p-3.5 backdrop-blur-xs animate-in fade-in-50 duration-150">
              <div className="flex items-start gap-2.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-rose-100 text-rose-700">
                  <Trash2 className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-rose-950">
                    Hapus riwayat percakapan?
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-rose-700">
                    Semua pesan dan konteks yang disimpan akan dihapus.
                  </p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={clearing}
                      onClick={() => setShowConfirmClear(false)}
                      className="inline-flex min-h-8 items-center rounded-md border border-rose-200 bg-surface px-2.5 text-xs font-semibold text-rose-900 hover:bg-rose-100/60 transition-colors"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={clearing}
                      onClick={() => void handleClearChat()}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-rose-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-rose-700 disabled:opacity-60 transition-colors"
                    >
                      {clearing ? <Loader2 className="size-3 animate-spin" /> : null}
                      {clearing ? 'Menghapus...' : 'Ya, Hapus'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Feed Pesan (Area Percakapan yang Lega & Kontras) */}
          <div
            ref={feedRef}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto bg-slate-50/60 px-4 py-4"
            aria-live="polite"
            aria-relevant="additions text"
          >
            {messages.map((message) => {
              const isMitra = message.author === 'mitra'

              return (
                <div
                  key={message.id}
                  className={`flex ${isMitra ? 'justify-end' : 'justify-start items-start gap-2.5'}`}
                >
                  {!isMitra ? (
                    <div className="grid size-7 shrink-0 place-items-center rounded-full border border-line bg-white p-0.5 shadow-2xs mt-0.5">
                      <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="" className="size-full object-contain" />
                    </div>
                  ) : null}

                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-2xs ${
                      isMitra
                        ? 'bg-ink-900 text-white rounded-tr-xs'
                        : 'border border-line/80 bg-surface text-ink-900 rounded-tl-xs'
                    }`}
                  >
                    {isMitra ? (
                      <p className="whitespace-pre-wrap break-words">{message.text}</p>
                    ) : (
                      <AssistantMessageText text={message.text} />
                    )}

                    {/* Badge Sumber AI */}
                    {message.source === 'llm' ? (
                      <div className="mt-2 flex items-center gap-1 text-[10px] font-semibold text-indigo-600">

                        <span>Daisuki Asisten</span>
                      </div>
                    ) : null}

                    {/* Tombol Panduan Cepat (Tour) */}
                    {message.tour ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false)
                          onStartTour(message.tour!)
                        }}
                        className="mt-3 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-ink-900 px-3 py-2 text-xs font-semibold text-white shadow-xs hover:bg-ink-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 cursor-pointer"
                      >
                        <span>{message.tourLabel ?? 'Buka Fitur Ini Sekarang'}</span>
                        <ArrowUp className="size-3.5 rotate-45" />
                      </button>
                    ) : null}

                    {/* Feedback Jempol (Sangat Ringkas & Unobtrusive) */}
                    {!isMitra && message.interactionId ? (
                      <div
                        className="mt-2.5 flex items-center justify-between border-t border-line/50 pt-2 text-xs text-muted"
                        aria-label="Nilai jawaban"
                      >
                        <span className="text-[11px]">Jawaban membantu?</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void rate(message, 1)}
                            aria-label="Jawaban membantu"
                            aria-pressed={message.feedback === 1}
                            className={`grid size-7 place-items-center rounded-md transition-colors ${
                              message.feedback === 1
                                ? 'bg-ok-bg text-ok-fg'
                                : 'hover:bg-slate-100 text-muted hover:text-ink-900'
                            }`}
                          >
                            <ThumbsUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void rate(message, -1)}
                            aria-label="Jawaban tidak membantu"
                            aria-pressed={message.feedback === -1}
                            className={`grid size-7 place-items-center rounded-md transition-colors ${
                              message.feedback === -1
                                ? 'bg-crit-bg text-crit-fg'
                                : 'hover:bg-slate-100 text-muted hover:text-ink-900'
                            }`}
                          >
                            <ThumbsDown className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}

            {/* Indikator Mengetik AI */}
            {busy ? (
              <div className="flex items-center gap-2 text-xs text-muted pl-9" role="status">
                <Loader2 className="size-3.5 animate-spin text-ink-700" aria-hidden="true" />
                <span>Menyiapkan jawaban cerdas...</span>
              </div>
            ) : null}
          </div>

          {/* Footer Input & Quick Suggestions */}
          <div className="border-t border-line/70 bg-surface p-3 sm:p-3.5">
            {/* Quick Reply Pills */}
            <div
              className="mb-2.5 flex flex-wrap gap-1.5"
              aria-label="Pertanyaan cepat"
            >
              {replies.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  onClick={() => void send(reply)}
                  disabled={busy}
                  className="rounded-full border border-line bg-slate-50/80 px-2.5 py-1 text-left text-xs font-medium text-ink-800 shadow-2xs transition-all hover:border-ink-400 hover:bg-surface disabled:opacity-50 cursor-pointer"
                >
                  {reply}
                </button>
              ))}
            </div>

            {error ? (
              <p className="mb-2 text-xs font-medium text-crit-fg" role="alert">
                {error}
              </p>
            ) : null}

            <div className="mb-2 flex items-center justify-between gap-2">
              <ChatModelSelector
                value={modelChoice}
                onChange={handleModelChoiceChange}
                catalog={modelCatalog}
                loadingCatalog={loadingCatalog}
                onRefreshCatalog={() => void refreshModelCatalog(true)}
                disabled={busy}
              />
            </div>

            {/* Form Input Pesan Modern */}
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void send(draft)
              }}
              className="relative flex items-center"
            >
              <label htmlFor="mitra-ai-input" className="sr-only">
                Tulis pertanyaan tentang inventaris Daisuki
              </label>
              <input
                ref={inputRef}
                id="mitra-ai-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={500}
                disabled={busy || quotaExhausted}
                placeholder={
                  quotaExhausted
                    ? 'Kuota chat 5 jam penuh. Tunggu cooldown...'
                    : 'Tanya stok, restock, resi...'
                }
                className="w-full rounded-full border border-line bg-slate-50/70 py-2.5 pl-4 pr-12 text-sm text-ink-900 placeholder:text-muted transition-all focus:bg-surface focus:border-ink-700 focus:outline-none focus:ring-2 focus:ring-ink-700/20 disabled:cursor-not-allowed disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={busy || quotaExhausted || !draft.trim()}
                aria-label="Kirim pertanyaan"
                className="absolute right-1.5 grid size-8 place-items-center rounded-full bg-ink-900 text-white shadow-xs transition-all hover:bg-ink-800 disabled:opacity-30 disabled:hover:bg-ink-900 cursor-pointer"
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        </section>
      ) : null}
    </div>
  )
}
