import { useQuery } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import {
  getProvinces,
  getRegencies,
  getDistricts,
  getVillages,
  type RegionOption,
} from '@/lib/api'

export interface RegionCodes {
  province_code: string
  regency_code: string
  district_code: string
  village_code: string
}

export const emptyRegion: RegionCodes = {
  province_code: '',
  regency_code: '',
  district_code: '',
  village_code: '',
}

export type { RegionOption }

export function RegionPicker({
  value,
  onChange,
  idPrefix,
  required = false,
  theme = 'default',
}: {
  value: RegionCodes
  onChange: (value: RegionCodes) => void
  idPrefix: string
  required?: boolean
  theme?: 'default' | 'mitra'
}) {
  const provinces = useQuery<RegionOption[]>({
    queryKey: ['regions', 'provinces'],
    queryFn: () => getProvinces(),
    staleTime: 24 * 60 * 60 * 1000,
  })
  const regencies = useQuery<RegionOption[]>({
    queryKey: ['regions', 'regencies', value.province_code],
    queryFn: () => getRegencies(value.province_code),
    enabled: !!value.province_code,
    staleTime: 24 * 60 * 60 * 1000,
  })
  const districts = useQuery<RegionOption[]>({
    queryKey: ['regions', 'districts', value.regency_code],
    queryFn: () => getDistricts(value.regency_code),
    enabled: !!value.regency_code,
    staleTime: 24 * 60 * 60 * 1000,
  })
  const villages = useQuery<RegionOption[]>({
    queryKey: ['regions', 'villages', value.district_code],
    queryFn: () => getVillages(value.district_code),
    enabled: !!value.district_code,
    staleTime: 24 * 60 * 60 * 1000,
  })
  const fields = [
    { key: 'province_code', label: 'Provinsi', options: provinces.data, query: provinces, enabled: true },
    { key: 'regency_code', label: 'Kabupaten/kota', options: regencies.data, query: regencies, enabled: !!value.province_code },
    { key: 'district_code', label: 'Kecamatan', options: districts.data, query: districts, enabled: !!value.regency_code },
    { key: 'village_code', label: 'Kelurahan/desa', options: villages.data, query: villages, enabled: !!value.district_code },
  ] as const

  if (theme === 'mitra') {
    return (
      <fieldset className="rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] p-4 sm:p-5">
        <legend className="sr-only">Wilayah</legend>
        <div className="mb-4 flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)]"
          >
            <MapPin className="size-4" />
          </span>
          <span className="font-[var(--mitra-font-display)] text-sm font-bold text-[var(--mitra-ink)]">
            Wilayah
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fields.map((field) => (
            <div key={field.key} className="group">
              <label
                htmlFor={`${idPrefix}-${field.key}`}
                className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)] transition-colors group-focus-within:text-[var(--mitra-brand)]"
              >
                {field.label}
              </label>
              <select
                id={`${idPrefix}-${field.key}`}
                data-tour={
                  idPrefix === 'profile-region' && field.key === 'province_code'
                    ? 'profile-region'
                    : undefined
                }
                value={value[field.key]}
                required={required || Object.values(value).some(Boolean)}
                disabled={!field.enabled || field.query.isPending || field.query.isError}
                onChange={(event) => {
                  const code = event.target.value
                  if (field.key === 'province_code')
                    onChange({
                      province_code: code,
                      regency_code: '',
                      district_code: '',
                      village_code: '',
                    })
                  if (field.key === 'regency_code')
                    onChange({
                      ...value,
                      regency_code: code,
                      district_code: '',
                      village_code: '',
                    })
                  if (field.key === 'district_code')
                    onChange({ ...value, district_code: code, village_code: '' })
                  if (field.key === 'village_code')
                    onChange({ ...value, village_code: code })
                }}
                className="min-h-12 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-base text-[var(--mitra-ink)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none focus:ring-2 focus:ring-[var(--mitra-brand)]/20 disabled:cursor-not-allowed disabled:bg-[var(--mitra-bg-app)]/70 disabled:text-[var(--mitra-ink-muted)]"
              >
                <option value="">
                  {field.query.isPending && field.enabled
                    ? 'Memuat...'
                    : `Pilih ${field.label.toLowerCase()}`}
                </option>
                {field.options?.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name}
                  </option>
                ))}
              </select>
              {field.query.isError ? (
                <button
                  type="button"
                  onClick={() => void field.query.refetch()}
                  className="mt-1 min-h-11 text-sm font-medium text-[var(--mitra-status-crit-fg)] underline focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
                >
                  Gagal memuat {field.label.toLowerCase()}. Coba lagi
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </fieldset>
    )
  }

  return (
    <fieldset className="grid gap-4 sm:grid-cols-2">
      <legend className="mb-3 text-sm font-semibold text-ink-900">Wilayah</legend>
      {fields.map((field) => (
        <div key={field.key}>
          <label htmlFor={`${idPrefix}-${field.key}`} className="mb-1.5 block text-sm font-semibold text-ink-900">{field.label}</label>
          <select
            id={`${idPrefix}-${field.key}`}
            data-tour={idPrefix === 'profile-region' && field.key === 'province_code' ? 'profile-region' : undefined}
            value={value[field.key]}
            required={required || Object.values(value).some(Boolean)}
            disabled={!field.enabled || field.query.isPending || field.query.isError}
            onChange={(event) => {
              const code = event.target.value
              if (field.key === 'province_code') onChange({ province_code: code, regency_code: '', district_code: '', village_code: '' })
              if (field.key === 'regency_code') onChange({ ...value, regency_code: code, district_code: '', village_code: '' })
              if (field.key === 'district_code') onChange({ ...value, district_code: code, village_code: '' })
              if (field.key === 'village_code') onChange({ ...value, village_code: code })
            }}
            className="min-h-11 w-full rounded-md border border-line bg-surface px-3 text-base text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 disabled:bg-ink-50 disabled:text-muted"
          >
            <option value="">{field.query.isPending && field.enabled ? 'Memuat...' : `Pilih ${field.label.toLowerCase()}`}</option>
            {field.options?.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
          </select>
          {field.query.isError ? (
            <button type="button" onClick={() => void field.query.refetch()} className="mt-1 min-h-11 text-sm font-medium text-crit-fg underline focus-visible:outline-2 focus-visible:outline-crit">
              Gagal memuat {field.label.toLowerCase()}. Coba lagi
            </button>
          ) : null}
        </div>
      ))}
    </fieldset>
  )
}
