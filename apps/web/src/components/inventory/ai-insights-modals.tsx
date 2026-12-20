import { useMemo } from 'react'
import { AdminModal, StatusBadge } from '@/components/ui-app'
import { ThreeDPieChart, type ThreeDPieSlice } from './three-d-pie-chart'

// ==========================================
// 1. MODAL 4 PRODUK PALING LAKU
// ==========================================

export interface ProductSalesItem {
  rank: number
  product_name: string
  category: string
  weekly_units: number
  share_pct: number
  daily_velocity?: number
  central_stock?: number
}

export function ProductSalesDetailModal({
  open,
  onOpenChange,
  products,
  periodDays = 7,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  products: ProductSalesItem[]
  totalUnits: number
  periodDays?: number
}) {
  const periodLabel = periodDays === 1 ? '1 hari' : `${periodDays} hari`
  const pieSlices: ThreeDPieSlice[] = useMemo(() => {
    return products.map((item) => ({
      id: item.product_name,
      label: item.product_name,
      sublabel: item.category,
      value: item.weekly_units,
      badge: `${item.share_pct}%`,
    }))
  }, [products])

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      title="Analisis konsumsi 4 produk"
      description="Pangsa pasar dan perbandingan konsumsi 4 produk resmi Daisuki di seluruh mitra & wilayah."
      maxWidthClass="sm:max-w-4xl"
    >
      <div className="space-y-6">
        <ThreeDPieChart
          slices={pieSlices}
          title="Pangsa konsumsi 4 produk Daisuki"
          subtitle="Proporsi penurunan stok fisik yang dilaporkan cabang pada periode sumber"
          unitLabel="pcs berkurang"
          legendTitle="Daftar produk"
          donutOnly
        />

        <div className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
            <h4 className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
              Rincian penjualan 4 produk resmi
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[14px]">
              <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
                <tr>
                  <th className="px-4 py-3">Peringkat &amp; produk</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3 text-right">Terjual ({periodLabel})</th>
                  <th className="px-4 py-3 text-right">Porsi pangsa</th>
                  {products.some((p) => p.central_stock !== undefined) ? (
                    <th className="px-4 py-3 text-right">Stok gudang pusat</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {products.map((item, idx) => (
                  <tr
                    key={item.product_name}
                    className="transition-colors hover:bg-[var(--surface-muted)]/60"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                            idx === 0
                              ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                              : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-[var(--ink)]">
                          {item.product_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[13px] text-[var(--ink-muted)]">
                      {item.category}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--ink)]">
                      {item.weekly_units.toLocaleString('id-ID')} pcs
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <StatusBadge tone="neutral" hideDot>
                        {item.share_pct}%
                      </StatusBadge>
                    </td>
                    {item.central_stock !== undefined ? (
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--ink)]">
                        {item.central_stock.toLocaleString('id-ID')} pcs
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AdminModal>
  )
}

// ==========================================
// 2. MODAL MITRA PALING LAKU
// ==========================================

export interface TopPartnerItem {
  partner_id: string
  partner_name: string
  region?: string
  partner_type?: string
  weekly_consumption: number
  daily_velocity?: number
  turnover_rate?: number
  top_product?: string
  percentage?: number
}

export function TopPartnersDetailModal({
  open,
  onOpenChange,
  partners,
  periodDays = 7,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  partners: TopPartnerItem[]
  periodDays?: number
}) {
  const periodLabel = periodDays === 1 ? '1 hari' : `${periodDays} hari`
  const safeDays = Math.max(1, periodDays)
  const pieSlices: ThreeDPieSlice[] = useMemo(() => {
    return partners.slice(0, 8).map((p) => ({
      id: p.partner_id || p.partner_name,
      label: p.partner_name,
      sublabel: p.region || p.partner_type || 'Cabang Mitra',
      value: p.weekly_consumption,
      badge: p.percentage ? `${p.percentage}%` : undefined,
    }))
  }, [partners])

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      title="Analisis mitra paling laku"
      description={`Peringkat cabang mitra dengan konsumsi dan perputaran stok tertinggi di seluruh wilayah (${periodLabel}).`}
      maxWidthClass="sm:max-w-4xl"
    >
      <div className="space-y-6">
        {partners.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
            <p className="text-[14px] font-semibold text-[var(--ink)]">
              Belum ada konsumsi mitra pada periode ini
            </p>
            <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
              Tidak ada pengurangan stok yang tercatat selama {periodLabel}.
            </p>
          </div>
        ) : (
          <>
            <ThreeDPieChart
              slices={pieSlices}
              title="Porsi kontribusi konsumsi antar mitra"
              subtitle="Perbandingan pengeluaran stok per cabang mitra (8 mitra teratas)"
              unitLabel="pcs konsumsi"
              legendTitle="Cabang mitra"
              donutOnly
            />

            <div className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
                <h4 className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                  Daftar peringkat konsumsi seluruh mitra
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-[14px]">
                  <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
                    <tr>
                      <th className="px-4 py-3">Peringkat &amp; mitra</th>
                      <th className="px-4 py-3">Wilayah</th>
                      <th className="px-4 py-3 text-right">Konsumsi ({periodLabel})</th>
                      <th className="px-4 py-3 text-right">Laju harian</th>
                      <th className="px-4 py-3">Produk terlaris di toko</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {partners.map((item, idx) => (
                      <tr
                        key={`${item.partner_name}-${idx}`}
                        className="transition-colors hover:bg-[var(--surface-muted)]/60"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                                idx === 0
                                  ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-[var(--ink)]">
                                {item.partner_name}
                              </p>
                              {item.partner_type ? (
                                <p className="text-[12px] leading-[16px] capitalize text-[var(--ink-muted)]">
                                  {item.partner_type}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-[13px] text-[var(--ink-muted)]">
                          {item.region || 'Wilayah cabang'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--ink)]">
                          {item.weekly_consumption.toLocaleString('id-ID')} pcs
                        </td>
                        <td className="px-4 py-3.5 text-right text-[13px] tabular-nums text-[var(--ink-muted)]">
                          ~{item.daily_velocity ?? Math.round(item.weekly_consumption / safeDays)} pcs/hari
                        </td>
                        <td className="px-4 py-3.5 text-[13px] font-medium text-[var(--ink)]">
                          {item.top_product || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminModal>
  )
}

// ==========================================
// 3. MODAL WILAYAH PALING LAKU
// ==========================================

export interface RegionRestockItem {
  region: string
  province?: string
  restock_units: number
  partner_count: number
  percentage?: number
  metric_label?: string
  unit_label?: string
}

export function TopRegionsDetailModal({
  open,
  onOpenChange,
  regions,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  regions: RegionRestockItem[]
}) {
  const pieSlices: ThreeDPieSlice[] = useMemo(() => {
    return regions.map((r) => ({
      id: r.region,
      label: r.region,
      sublabel: `${r.partner_count} mitra cabang`,
      value: r.restock_units,
      badge: r.percentage ? `${r.percentage}%` : undefined,
    }))
  }, [regions])
  const metricLabel = regions[0]?.metric_label ?? 'Aktivitas wilayah'
  const unitLabel = regions[0]?.unit_label ?? 'kejadian'

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      title="Aktivitas wilayah"
      description={`Perbandingan ${metricLabel.toLowerCase()} berdasarkan data wilayah yang tersedia.`}
      maxWidthClass="sm:max-w-4xl"
    >
      <div className="space-y-6">
        {regions.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
            <p className="text-[14px] font-semibold text-[var(--ink)]">
              Belum ada aktivitas wilayah pada periode ini
            </p>
            <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
              Tidak ada wilayah dengan konsumsi produk yang tercatat pada periode yang dipilih.
            </p>
          </div>
        ) : (
          <>
            <ThreeDPieChart
              slices={pieSlices}
              title={`${metricLabel} per wilayah`}
              subtitle="Proporsi tiap kabupaten atau kota"
              unitLabel={unitLabel}
              legendTitle="Daerah / wilayah"
              donutOnly
            />

            <div className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
                <h4 className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                  Peringkat wilayah berdasarkan {metricLabel.toLowerCase()}
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-[14px]">
                  <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
                    <tr>
                      <th className="px-4 py-3">Peringkat &amp; wilayah</th>
                      <th className="px-4 py-3 text-center">Jumlah mitra</th>
                      <th className="px-4 py-3 text-right">{metricLabel}</th>
                      <th className="px-4 py-3 text-right">Rata-rata per cabang</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {regions.map((item, idx) => (
                      <tr
                        key={item.region}
                        className="transition-colors hover:bg-[var(--surface-muted)]/60"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                                idx === 0
                                  ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="font-semibold text-[var(--ink)]">
                              {item.region}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-center text-[13px] text-[var(--ink-muted)] tabular-nums">
                          {item.partner_count} cabang
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--ink)]">
                          {item.restock_units.toLocaleString('id-ID')} {unitLabel}
                        </td>
                        <td className="px-4 py-3.5 text-right text-[13px] tabular-nums text-[var(--ink-muted)]">
                          ~{Math.round(item.restock_units / Math.max(1, item.partner_count))}{' '}
                          {unitLabel}/cabang
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminModal>
  )
}

// ==========================================
// 4. MODAL MITRA PALING AKTIF UPDATE STOK
// ==========================================

export interface PartnerActivityItem {
  partner_id: string
  partner_name: string
  total_logs: number
  active_days: number
  last_report_day?: string
  compliance_status: 'Sangat Disiplin' | 'Cukup Aktif' | 'Perlu Perhatian'
}

export function ActiveReportingPartnersModal({
  open,
  onOpenChange,
  partners,
  periodDays = 7,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  partners: PartnerActivityItem[]
  periodDays?: number
}) {
  const periodLabel = periodDays === 1 ? '1 hari' : `${periodDays} hari`
  const safeDays = Math.max(1, periodDays)
  const pieSlices: ThreeDPieSlice[] = useMemo(() => {
    return partners.slice(0, 8).map((p) => ({
      id: p.partner_id || p.partner_name,
      label: p.partner_name,
      sublabel: `${p.active_days}/${safeDays} hari aktif`,
      value: p.total_logs,
      badge: `${p.total_logs} log`,
    }))
  }, [partners, safeDays])

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      title="Analisis mitra paling aktif update stok"
      description={`Peringkat kepatuhan dan keaktifan mitra menginput laporan stok fisik harian dari data log sistem (${periodLabel}).`}
      maxWidthClass="sm:max-w-4xl"
    >
      <div className="space-y-6">
        {partners.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
            <p className="text-[14px] font-semibold text-[var(--ink)]">
              Belum ada laporan stok pada periode ini
            </p>
            <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
              Tidak ada mitra yang mengirim laporan stok fisik selama {periodLabel}.
            </p>
          </div>
        ) : (
          <>
            <ThreeDPieChart
              slices={pieSlices}
              title="Proporsi keaktifan update stok antar cabang"
              subtitle="Visualisasi frekuensi entri laporan stok fisik harian per cabang mitra"
              unitLabel="kali update"
              legendTitle="Mitra teraktif"
              donutOnly
            />

            <div className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
                <h4 className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                  Peringkat kepatuhan laporan stok fisik mitra
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[580px] text-left text-[14px]">
                  <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
                    <tr>
                      <th className="px-4 py-3">Peringkat &amp; cabang mitra</th>
                      <th className="px-4 py-3 text-right">Total log update</th>
                      <th className="px-4 py-3 text-center">Hari aktif ({periodLabel})</th>
                      <th className="px-4 py-3 text-center">Status disiplin SOP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {partners.map((item, idx) => (
                      <tr
                        key={item.partner_id || item.partner_name}
                        className="transition-colors hover:bg-[var(--surface-muted)]/60"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                                idx === 0
                                  ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="font-semibold text-[var(--ink)]">
                              {item.partner_name}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--ink)]">
                          {item.total_logs} log
                        </td>
                        <td className="px-4 py-3.5 text-center text-[13px] text-[var(--ink-muted)] tabular-nums">
                          {item.active_days} dari {periodLabel}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <StatusBadge
                            tone={
                              item.compliance_status === 'Sangat Disiplin'
                                ? 'success'
                                : item.compliance_status === 'Cukup Aktif'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {item.compliance_status}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminModal>
  )
}
