import { CheckCircle2, FileJson, FileText, Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AnalysisArtifacts, AnalysisRun } from '@/lib/api'
import { AdminButton, AdminModal, SkeletonModalBody, StatusBadge } from '@/components/ui-app'

export function AnalysisRunPreviewModal({
  run,
  artifacts,
  loading,
  open,
  continuing,
  onOpenChange,
  onContinue,
}: {
  run: AnalysisRun | null
  artifacts?: AnalysisArtifacts
  loading: boolean
  open: boolean
  continuing: boolean
  onOpenChange: (open: boolean) => void
  onContinue: () => void
}) {
  const isRetryableFailed = run?.status === 'failed' && Boolean(artifacts)
  const canContinue =
    Boolean(artifacts) &&
    !continuing &&
    (['draft', 'approved'].includes(run?.status ?? '') || isRetryableFailed)

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      title="Pratinjau hasil Data Science"
      description="Tinjau laporan Data Science untuk run ini, lalu jalankan analisis AI."
      headerExtra={
        run ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] leading-[16px] text-[var(--ink-muted)]">
            <StatusBadge tone="neutral" hideDot>
              {run.start_date} s/d {run.end_date}
            </StatusBadge>
            <span className="truncate font-mono">Run {run.id}</span>
          </div>
        ) : undefined
      }
      maxWidthClass="sm:max-w-5xl"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
            AI hanya dapat memproses file dari run yang sama.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <AdminButton
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              Tutup
            </AdminButton>
            <AdminButton
              type="button"
              variant="primary"
              onClick={onContinue}
              disabled={!canContinue}
              className="w-full sm:w-auto"
            >
              {continuing ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Menjalankan AI...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  <span>{isRetryableFailed ? 'Ulangi analisis & training' : 'Mulai analisis & training'}</span>
                </>
              )}
            </AdminButton>
          </div>
        </div>
      }
    >
      {loading ? (
        <SkeletonModalBody rows={3} label="Memuat file laporan..." />
      ) : artifacts ? (
        <div className="space-y-4">
          {run?.status === 'failed' ? (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] leading-[18px] text-[var(--danger)]"
            >
              <strong className="font-semibold">Training sebelumnya gagal:</strong>{' '}
              {run.error || 'Proses analisis AI terhenti. Anda dapat menekan tombol di bawah untuk mengulangi training dari laporan Data Science yang sudah tersimpan.'}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <FileCard
              icon={<FileJson className="size-4 text-[var(--brand)]" />}
              label="JSON analitik"
              value={`${artifacts.manifest.partner_product_rows ?? 0} baris · ${artifacts.manifest.product_count ?? 0} produk`}
            />
            <FileCard
              icon={<FileText className="size-4 text-[var(--brand)]" />}
              label="CSV handoff"
              value="Preview 15 baris pertama"
            />
            <FileCard
              icon={<FileText className="size-4 text-[var(--brand)]" />}
              label="Laporan Markdown"
              value="Ringkasan eksekutif"
            />
          </div>

          <section className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
              Lima file kategori Data Science &amp; AI Insights
            </h3>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {(['products', 'partners', 'regions', 'reporting'] as const).map(
                (key) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-3 py-2 text-[12px] leading-[16px]"
                  >
                    <span className="truncate font-mono text-[var(--ink)]">
                      category_{key}.json
                    </span>
                    <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
                      {artifacts.categories[key].items.length} baris
                    </span>
                  </div>
                ),
              )}
              {artifacts.categories.all_data ? (
                <div className="flex items-center justify-between gap-2 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-3 py-2 text-[12px] leading-[16px] sm:col-span-2">
                  <span className="truncate font-mono font-semibold text-[var(--ink)]">
                    category_all_data.json (profil, alamat, PIC &amp; log per hari/jam)
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
                    {artifacts.categories.all_data.items.length} mitra
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          {artifacts.categories.all_data ? (
            <Preview title="category_all_data.json (contoh mitra & detail log per hari/jam)">
              <pre className="admin-scroll-thin max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-[var(--ink)]">
                {JSON.stringify(
                  artifacts.categories.all_data.items.slice(0, 3),
                  null,
                  2,
                )}
              </pre>
            </Preview>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Preview title="weekly_analytics_summary.json">
              <pre className="admin-scroll-thin max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-[var(--ink)]">
                {JSON.stringify(artifacts.json, null, 2).slice(0, 12000)}
              </pre>
            </Preview>
            <Preview title="weekly_analytics_report.md">
              <pre className="admin-scroll-thin max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-[var(--ink)]">
                {artifacts.markdown}
              </pre>
            </Preview>
          </div>

          <Preview title="cleaned_inventory_summary.csv">
            <pre className="admin-scroll-thin max-h-56 overflow-auto whitespace-pre font-mono text-[12px] leading-[18px] text-[var(--ink)]">
              {artifacts.csv_preview}
            </pre>
          </Preview>

          {artifacts.logs_csv_preview ? (
            <Preview
              title={`cleaned_stock_logs.csv (${artifacts.manifest.log_rows ?? 'seluruh'} baris log bersih)`}
            >
              <pre className="admin-scroll-thin max-h-56 overflow-auto whitespace-pre font-mono text-[12px] leading-[18px] text-[var(--ink)]">
                {artifacts.logs_csv_preview}
              </pre>
            </Preview>
          ) : null}

          <section
            className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] p-4"
            aria-labelledby="training-source-title"
          >
            <h3
              id="training-source-title"
              className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]"
            >
              Sumber training model
            </h3>
            <p
              className="mt-1 text-[13px] leading-[18px] text-[var(--ink-muted)]"
              aria-live="polite"
            >
              Hasil analisis melatih model risiko stok dan memperbarui konteks chatbot.
            </p>
          </section>

          {run?.steps.length ? (
            <section
              className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4"
              aria-label="Progres analisis AI"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                  Progres AI Engineer
                </h3>
                <StatusBadge tone="neutral" hideDot>
                  {run.steps.filter((step) => step.status === 'succeeded').length}/
                  {run.steps.length} selesai
                </StatusBadge>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-all"
                  style={{
                    width: `${Math.round(
                      (run.steps.filter((step) => step.status === 'succeeded').length /
                        Math.max(1, run.steps.length)) *
                        100,
                    )}%`,
                  }}
                />
              </div>
              <ol className="mt-3 grid gap-1.5 text-[12px] leading-[16px] sm:grid-cols-2">
                {run.steps.map((step, index) => (
                  <li
                    key={step.label}
                    className={
                      step.status === 'failed'
                        ? 'font-medium text-[var(--danger)]'
                        : step.status === 'succeeded'
                          ? 'font-medium text-[var(--success)]'
                          : 'text-[var(--ink-muted)]'
                    }
                  >
                    {index + 1}. {step.label} ·{' '}
                    {step.status === 'succeeded'
                      ? 'Selesai'
                      : step.status === 'failed'
                        ? 'Gagal'
                        : 'Berjalan'}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>
      ) : (
        <p className="py-12 text-center text-[14px] text-[var(--ink-muted)]">
          File hasil analisis belum tersedia.
        </p>
      )}
    </AdminModal>
  )
}

function FileCard({
  icon,
  label,
  value,
}: {
  icon: ReactNode
  label: string
  value: string
}) {
  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5">
      <div className="flex items-center gap-2 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
        <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-[var(--brand-soft)]">
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-1.5 text-[12px] leading-[16px] text-[var(--ink-muted)]">
        {value}
      </p>
    </div>
  )
}

function Preview({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
      <h3 className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2.5 font-mono text-[12px] leading-[16px] font-semibold text-[var(--ink)]">
        {title}
      </h3>
      <div className="bg-[var(--surface)] p-3.5">{children}</div>
    </section>
  )
}
