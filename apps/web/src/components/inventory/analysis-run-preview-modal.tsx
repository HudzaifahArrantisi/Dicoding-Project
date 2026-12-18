import { useState } from 'react'
import { CheckCircle2, ChevronDown, Loader2 } from 'lucide-react'
import type { AnalysisArtifacts, AnalysisRun } from '@/lib/api'
import {
  AdminButton,
  AdminModal,
  SkeletonModalBody,
  StatusBadge,
} from '@/components/ui-app'

type StatusTone = 'success' | 'warning' | 'danger' | 'neutral'
type TechnicalTab = 'report' | 'partners' | 'summary' | 'csv'

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
]

function formatShortDateId(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length !== 3) return isoDate
  const year = parts[0]
  const monthIdx = Number(parts[1]) - 1
  const day = Number(parts[2])
  if (!Number.isFinite(day) || monthIdx < 0 || monthIdx > 11) return isoDate
  return `${day} ${SHORT_MONTHS_ID[monthIdx]} ${year}`
}

function formatPeriodRange(startDate: string, endDate: string): string {
  const start = formatShortDateId(startDate)
  const end = formatShortDateId(endDate)
  return start === end ? start : `${start} s/d ${end}`
}

function getRunStatusMeta(status?: AnalysisRun['status']): {
  label: string
  tone: StatusTone
} {
  switch (status) {
    case 'published':
      return { label: 'Model sudah aktif', tone: 'success' }
    case 'processing':
      return { label: 'Sedang dilatih', tone: 'warning' }
    case 'failed':
      return { label: 'Training gagal', tone: 'danger' }
    case 'rejected':
      return { label: 'Ditolak', tone: 'danger' }
    case 'creating':
      return { label: 'Menyiapkan data', tone: 'neutral' }
    default:
      return { label: 'Siap dilatih', tone: 'neutral' }
  }
}

export function AnalysisRunPreviewModal({
  run,
  artifacts,
  loading,
  open,
  continuing,
  onOpenChange,
  onContinue,
  externalReferences = [],
}: {
  run: AnalysisRun | null
  artifacts?: AnalysisArtifacts
  loading: boolean
  open: boolean
  continuing: boolean
  onOpenChange: (open: boolean) => void
  onContinue: () => void
  externalReferences?: Array<{ id: string; file_name: string; category: string }>
}) {
  const [showTechnical, setShowTechnical] = useState(false)
  const [technicalTab, setTechnicalTab] = useState<TechnicalTab>('report')

  const isRetryableFailed = run?.status === 'failed' && Boolean(artifacts)
  const canContinue =
    Boolean(artifacts) &&
    !continuing &&
    (['draft', 'approved'].includes(run?.status ?? '') || isRetryableFailed)

  const statusMeta = getRunStatusMeta(run?.status)

  const productCount =
    artifacts?.categories.products.items.length ||
    artifacts?.manifest.product_count ||
    0
  const partnerCount =
    artifacts?.categories.all_data?.items.length ??
    artifacts?.categories.partners.items.length ??
    0
  const regionCount = artifacts?.categories.regions.items.length ?? 0
  const stockRecordCount =
    artifacts?.manifest.log_rows ??
    artifacts?.manifest.partner_product_rows ??
    0
  const stockRecordLabel =
    artifacts?.manifest.log_rows != null ? 'Log stok tercatat' : 'Data stok mitra'

  const completedSteps =
    run?.steps.filter((step) => step.status === 'succeeded').length ?? 0
  const totalSteps = run?.steps.length ?? 0

  return (
    <AdminModal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setShowTechnical(false)
        onOpenChange(nextOpen)
      }}
      title="Ringkasan Data Training AI"
      description="Periksa cakupan data periode ini sebelum memperbarui model analisis dan chatbot."
      headerExtra={
        run ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <StatusBadge tone="neutral" hideDot>
              Periode {formatPeriodRange(run.start_date, run.end_date)}
            </StatusBadge>
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
          </div>
        ) : undefined
      }
      maxWidthClass="sm:max-w-xl"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
            {run?.status === 'published'
              ? 'Model AI dari periode ini sudah aktif dipakai sistem.'
              : run?.status === 'processing'
                ? 'Proses training sedang berjalan di latar belakang.'
                : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <AdminButton
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              Tutup
            </AdminButton>
            {run?.status !== 'published' ? (
              <AdminButton
                type="button"
                variant="primary"
                onClick={onContinue}
                disabled={!canContinue}
                className="w-full sm:w-auto"
              >
                {continuing ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Melatih model AI...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    <span>
                      {isRetryableFailed
                        ? 'Ulangi training AI'
                        : 'Mulai training AI'}
                    </span>
                  </>
                )}
              </AdminButton>
            ) : null}
          </div>
        </div>
      }
    >
      {loading ? (
        <SkeletonModalBody rows={3} label="Memuat ringkasan data training..." />
      ) : artifacts ? (
        <div className="space-y-4">
          {run?.status === 'failed' ? (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-3 text-[13px] leading-[19px] text-[var(--danger)]"
            >
              <strong className="font-semibold">Training sebelumnya gagal:</strong>{' '}
              {run.error ||
                'Proses training terhenti. Tekan tombol di bawah untuk mengulangi training dari data periode ini.'}
            </div>
          ) : null}

          <section aria-label="Cakupan data training">
            <p className="text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
              Data yang siap dipelajari AI
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <SummaryMetric label="Produk Daisuki" value={productCount} unit="produk" />
              <SummaryMetric label="Mitra aktif periode ini" value={partnerCount} unit="mitra" />
              <SummaryMetric label="Cakupan wilayah" value={regionCount} unit="wilayah" />
              <SummaryMetric
                label={stockRecordLabel}
                value={stockRecordCount}
                unit="catatan"
              />
            </div>
            {externalReferences.length > 0 ? (
              <div className="mt-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] leading-[16px] font-semibold text-[var(--ink)]">
                    Referensi eksternal (RAG privat Admin)
                  </span>
                  <StatusBadge tone="neutral" hideDot>
                    <span className="tabular-nums">{externalReferences.length} file</span>
                  </StatusBadge>
                </div>
                <p className="mt-1 truncate text-[12px] leading-[17px] text-[var(--ink-muted)]" title={externalReferences.map((f) => f.file_name).join(', ')}>
                  {externalReferences.slice(0, 3).map((f) => f.file_name).join(', ')}
                  {externalReferences.length > 3 ? ` +${externalReferences.length - 3} lainnya` : ''}
                </p>
              </div>
            ) : null}
          </section>

          <section
            className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3.5"
            aria-labelledby="training-impact-title"
          >
            <h3
              id="training-impact-title"
              className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]"
            >
              Yang diperbarui saat training dijalankan
            </h3>
            <ul className="mt-2 space-y-1.5 text-[13px] leading-[19px] text-[var(--ink-muted)]">
              <li className="flex items-start gap-2">
                <span
                  className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--brand)]"
                  aria-hidden="true"
                />
                <span>
                  Prediksi status stok cabang (Aman, Waspada, Kritis) dan saran
                  restok.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span
                  className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--brand)]"
                  aria-hidden="true"
                />
                <span>
                  Konteks jawaban Chatbot AI agar mengikuti data periode ini.
                </span>
              </li>
              {externalReferences.length > 0 ? (
                <li className="flex items-start gap-2">
                  <span
                    className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--brand)]"
                    aria-hidden="true"
                  />
                  <span>
                    Indeks RAG privat Admin untuk {externalReferences.length} file referensi eksternal (terpisah dari data operasional &amp; Mitra).
                  </span>
                </li>
              ) : null}
            </ul>
          </section>

          {totalSteps > 0 && run ? (
            <section
              className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4"
              aria-label="Progres training AI"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                  Progres proses training
                </h3>
                <StatusBadge tone="neutral" hideDot>
                  {completedSteps}/{totalSteps} tahap
                </StatusBadge>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-all"
                  style={{
                    width: `${Math.round((completedSteps / Math.max(1, totalSteps)) * 100)}%`,
                  }}
                />
              </div>
              <ol className="mt-3 space-y-1.5 text-[12px] leading-[18px]">
                {run.steps.map((step, index) => (
                  <li
                    key={step.label}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="text-[var(--ink)]">
                      {index + 1}. {step.label}
                    </span>
                    <span
                      className={
                        step.status === 'failed'
                          ? 'shrink-0 font-semibold text-[var(--danger)]'
                          : step.status === 'succeeded'
                            ? 'shrink-0 font-semibold text-[var(--success)]'
                            : 'shrink-0 text-[var(--ink-muted)]'
                      }
                    >
                      {step.status === 'succeeded'
                        ? 'Selesai'
                        : step.status === 'failed'
                          ? 'Gagal'
                          : 'Berjalan'}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
            <button
              type="button"
              aria-expanded={showTechnical}
              onClick={() => setShowTechnical((prev) => !prev)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[12px] px-4 py-2.5 text-left text-[13px] leading-[18px] font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] cursor-pointer"
            >
              <span>Detail teknis untuk tim data (opsional)</span>
              <ChevronDown
                className={`size-4 shrink-0 transition-transform duration-150 ${showTechnical ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {showTechnical ? (
              <div className="space-y-3 border-t border-[var(--border)] px-4 py-3.5">
                {run ? (
                  <p className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
                    ID Run:{' '}
                    <span className="font-mono text-[var(--ink)]">{run.id}</span>
                  </p>
                ) : null}

                <div
                  role="tablist"
                  aria-label="Pratinjau file teknis"
                  className="flex flex-wrap gap-1.5"
                >
                  {(
                    [
                      { id: 'report', label: 'Laporan' },
                      { id: 'partners', label: 'Data mitra' },
                      { id: 'summary', label: 'Ringkasan JSON' },
                      { id: 'csv', label: 'CSV bersih' },
                    ] as const
                  ).map((tab) => {
                    const active = technicalTab === tab.id
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTechnicalTab(tab.id)}
                        className={`min-h-9 rounded-[var(--r-control)] px-3 text-[12px] leading-[16px] font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] ${
                          active
                            ? 'bg-[var(--ink)] text-white'
                            : 'bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    )
                  })}
                </div>

                <div className="overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)]">
                  <pre className="admin-scroll-thin max-h-56 overflow-auto whitespace-pre-wrap p-3 font-mono text-[11px] leading-[17px] text-[var(--ink)]">
                    {technicalTab === 'report'
                      ? artifacts.markdown || 'Laporan belum tersedia.'
                      : technicalTab === 'partners'
                        ? JSON.stringify(
                            (
                              artifacts.categories.all_data?.items ??
                              artifacts.categories.partners.items
                            ).slice(0, 3),
                            null,
                            2,
                          )
                        : technicalTab === 'summary'
                          ? JSON.stringify(artifacts.json, null, 2).slice(0, 12000)
                          : artifacts.csv_preview ||
                            artifacts.logs_csv_preview ||
                            'Preview CSV belum tersedia.'}
                  </pre>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : (
        <p className="py-10 text-center text-[14px] text-[var(--ink-muted)]">
          Data hasil analisis untuk periode ini belum tersedia.
        </p>
      )}
    </AdminModal>
  )
}

function SummaryMetric({
  label,
  value,
  unit,
}: {
  label: string
  value: number
  unit: string
}) {
  return (
    <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
      <p className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
        {label}
      </p>
      <p className="mt-1 flex items-baseline gap-1.5 font-display text-[22px] leading-[28px] font-bold tabular-nums text-[var(--ink)]">
        <span>{value.toLocaleString('id-ID')}</span>
        <span className="font-sans text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
          {unit}
        </span>
      </p>
    </div>
  )
}
