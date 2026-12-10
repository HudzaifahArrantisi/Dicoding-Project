import { useMemo, useState } from 'react'
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'

export type LogDataRangeMode = 'this_week' | 'last_week' | 'today' | 'yesterday' | 'day' | 'week'

export interface LogDataRange {
  mode: LogDataRangeMode
  start: string // YYYY-MM-DD (WIB)
  end: string // YYYY-MM-DD (WIB)
}

const DAY_MS = 86_400_000
const WEEKDAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const

const idMonthYearFormatter = new Intl.DateTimeFormat('id-ID', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const idShortDateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

const idFullDayDateFormatter = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export function getTodayWibKey(nowMs: number = Date.now()): string {
  return new Date(nowMs + 7 * 60 * 60_000).toISOString().slice(0, 10)
}

function addDays(dateKey: string, deltaDays: number): string {
  const ms = Date.parse(`${dateKey}T00:00:00Z`)
  return new Date(ms + deltaDays * DAY_MS).toISOString().slice(0, 10)
}

export function getWeekBoundsForDate(dateKey: string): { start: string; end: string } {
  const date = new Date(`${dateKey}T00:00:00Z`)
  const daysSinceMonday = (date.getUTCDay() + 6) % 7
  const start = addDays(dateKey, -daysSinceMonday)
  const end = addDays(start, 6)
  return { start, end }
}

/**
 * Default periode Log & Data: 7 hari kalender Minggu Ini (Senin s/d Minggu WIB).
 */
export function getDefaultLogDataWeekRange(nowMs: number = Date.now()): LogDataRange {
  const today = getTodayWibKey(nowMs)
  const { start, end } = getWeekBoundsForDate(today)
  return { mode: 'this_week', start, end }
}

export function formatLogDataRangeLabel(range: LogDataRange): string {
  if (range.start === range.end) {
    const label = idFullDayDateFormatter.format(new Date(`${range.start}T00:00:00Z`))
    if (range.mode === 'today') return `Hari ini · ${label}`
    if (range.mode === 'yesterday') return `Kemarin · ${label}`
    return label
  }
  const startDate = new Date(`${range.start}T00:00:00Z`)
  const endDate = new Date(`${range.end}T00:00:00Z`)
  const sameMonth = range.start.slice(0, 7) === range.end.slice(0, 7)
  const rangeText = sameMonth
    ? `${Number(range.start.slice(8))}–${idShortDateFormatter.format(endDate)} ${range.end.slice(0, 4)}`
    : `${idShortDateFormatter.format(startDate)} – ${idShortDateFormatter.format(endDate)} ${range.end.slice(0, 4)}`
  if (range.mode === 'this_week') return `Minggu ini · ${rangeText}`
  if (range.mode === 'last_week') return `Minggu lalu · ${rangeText}`
  return `Pekan · ${rangeText}`
}

export function formatLogDataShortBadge(range: LogDataRange): string {
  if (range.mode === 'this_week') return 'minggu ini'
  if (range.mode === 'last_week') return 'minggu lalu'
  if (range.mode === 'today') return 'hari ini'
  if (range.mode === 'yesterday') return 'kemarin'
  if (range.start === range.end) {
    return idShortDateFormatter.format(new Date(`${range.start}T00:00:00Z`))
  }
  const endDate = new Date(`${range.end}T00:00:00Z`)
  return `${Number(range.start.slice(8))}–${idShortDateFormatter.format(endDate)}`
}

export function LogDataCalendarFilter({
  value,
  onChange,
}: {
  value: LogDataRange
  onChange: (next: LogDataRange) => void
}) {
  const todayWib = useMemo(() => getTodayWibKey(), [])
  const thisWeek = useMemo(() => getWeekBoundsForDate(todayWib), [todayWib])
  const lastWeek = useMemo(
    () => ({ start: addDays(thisWeek.start, -7), end: addDays(thisWeek.start, -1) }),
    [thisWeek.start],
  )
  const yesterdayWib = useMemo(() => addDays(todayWib, -1), [todayWib])

  const [calendarOpen, setCalendarOpen] = useState(false)
  const [pickGranularity, setPickGranularity] = useState<'day' | 'week'>('day')
  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => ({
    year: Number(value.start.slice(0, 4)),
    month: Number(value.start.slice(5, 7)),
  }))

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(viewMonth.year, viewMonth.month - 1, 1))
    const daysInMonth = new Date(Date.UTC(viewMonth.year, viewMonth.month, 0)).getUTCDate()
    const leadingBlanks = (firstOfMonth.getUTCDay() + 6) % 7 // Monday = 0
    const cells: Array<{ dateKey: string; dayNum: number; inMonth: boolean }> = []

    const firstDateKey = `${viewMonth.year}-${String(viewMonth.month).padStart(2, '0')}-01`
    for (let i = leadingBlanks; i > 0; i--) {
      const dk = addDays(firstDateKey, -i)
      cells.push({ dateKey: dk, dayNum: Number(dk.slice(8)), inMonth: false })
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dk = `${viewMonth.year}-${String(viewMonth.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      cells.push({ dateKey: dk, dayNum: day, inMonth: true })
    }
    const remainder = cells.length % 7
    if (remainder !== 0) {
      const lastDateKey = cells[cells.length - 1].dateKey
      for (let i = 1; i <= 7 - remainder; i++) {
        const dk = addDays(lastDateKey, i)
        cells.push({ dateKey: dk, dayNum: Number(dk.slice(8)), inMonth: false })
      }
    }
    return cells
  }, [viewMonth.year, viewMonth.month])

  const monthLabel = useMemo(
    () => idMonthYearFormatter.format(new Date(Date.UTC(viewMonth.year, viewMonth.month - 1, 1))),
    [viewMonth.year, viewMonth.month],
  )

  const handleSelectDate = (dateKey: string) => {
    if (pickGranularity === 'week') {
      const bounds = getWeekBoundsForDate(dateKey)
      const mode: LogDataRangeMode =
        bounds.start === thisWeek.start
          ? 'this_week'
          : bounds.start === lastWeek.start
            ? 'last_week'
            : 'week'
      onChange({ mode, start: bounds.start, end: bounds.end })
      setCalendarOpen(false)
      return
    }
    const mode: LogDataRangeMode =
      dateKey === todayWib ? 'today' : dateKey === yesterdayWib ? 'yesterday' : 'day'
    onChange({ mode, start: dateKey, end: dateKey })
    setCalendarOpen(false)
  }

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month - 1 + delta, 1))
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }
    })
  }

  const presets: Array<{ id: LogDataRangeMode; label: string; range: LogDataRange }> = [
    { id: 'this_week', label: 'Minggu ini', range: { mode: 'this_week', ...thisWeek } },
    { id: 'last_week', label: 'Minggu lalu', range: { mode: 'last_week', ...lastWeek } },
    { id: 'today', label: 'Hari ini', range: { mode: 'today', start: todayWib, end: todayWib } },
    { id: 'yesterday', label: 'Kemarin', range: { mode: 'yesterday', start: yesterdayWib, end: yesterdayWib } },
  ]

  return (
    <section
      aria-label="Filter periode Log dan Data"
      className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)] sm:p-4"
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Preset periode cepat">
          {presets.map((preset) => {
            const active =
              value.start === preset.range.start && value.end === preset.range.end
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onChange(preset.range)
                  setViewMonth({
                    year: Number(preset.range.start.slice(0, 4)),
                    month: Number(preset.range.start.slice(5, 7)),
                  })
                }}
                aria-pressed={active}
                className={`min-h-9 cursor-pointer rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--brand)] text-white shadow-xs'
                    : 'border border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setViewMonth({
                year: Number(value.start.slice(0, 4)),
                month: Number(value.start.slice(5, 7)),
              })
              setCalendarOpen((open) => !open)
            }}
            aria-expanded={calendarOpen}
            className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              calendarOpen || value.mode === 'day' || value.mode === 'week'
                ? 'border-[var(--brand)]/40 bg-[var(--brand-soft)] text-[var(--brand)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <Calendar className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{formatLogDataRangeLabel(value)}</span>
            <ChevronDown
              className={`size-3.5 shrink-0 transition-transform duration-150 ${calendarOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {calendarOpen ? (
        <div className="mt-3 border-t border-[var(--border)] pt-3.5">
          <div className="mx-auto max-w-md rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3 sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Bulan sebelumnya"
                  className="grid size-8 cursor-pointer place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                </button>
                <span className="min-w-[136px] text-center text-sm font-semibold capitalize text-[var(--ink)]">
                  {monthLabel}
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Bulan berikutnya"
                  className="grid size-8 cursor-pointer place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setPickGranularity('day')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    pickGranularity === 'day'
                      ? 'bg-[var(--brand)] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Per tanggal
                </button>
                <button
                  type="button"
                  onClick={() => setPickGranularity('week')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    pickGranularity === 'week'
                      ? 'bg-[var(--brand)] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Per pekan (Sen–Min)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--ink-muted)]">
              {WEEKDAY_HEADERS.map((day) => (
                <div key={day} className="py-1">
                  {day}
                </div>
              ))}
            </div>

            <div className="mt-1 grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const isSelectedEdge =
                  cell.dateKey === value.start || cell.dateKey === value.end
                const isInRange =
                  cell.dateKey >= value.start && cell.dateKey <= value.end
                const isToday = cell.dateKey === todayWib

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleSelectDate(cell.dateKey)}
                    className={`relative flex h-9 cursor-pointer items-center justify-center rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                      isSelectedEdge
                        ? 'bg-[var(--brand)] text-white shadow-xs'
                        : isInRange
                          ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                          : cell.inMonth
                            ? 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                            : 'text-[var(--ink-muted)]/45 hover:bg-[var(--surface)]/60'
                    }`}
                  >
                    <span>{cell.dayNum}</span>
                    {isToday ? (
                      <span
                        className={`absolute bottom-1 size-1 rounded-full ${
                          isSelectedEdge ? 'bg-white' : 'bg-[var(--brand)]'
                        }`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                )
              })}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-[11px] text-[var(--ink-muted)]">
              <span>
                {pickGranularity === 'day'
                  ? 'Klik tanggal untuk melihat data hari tersebut.'
                  : 'Klik tanggal mana saja untuk memilih pekan Sen–Min.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onChange({ mode: 'this_week', ...thisWeek })
                  setViewMonth({
                    year: Number(thisWeek.start.slice(0, 4)),
                    month: Number(thisWeek.start.slice(5, 7)),
                  })
                  setCalendarOpen(false)
                }}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-semibold text-[var(--brand)] hover:underline"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                Minggu ini
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
