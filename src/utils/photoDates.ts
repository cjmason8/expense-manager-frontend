import { format, isValid, parseISO } from 'date-fns'

export const PHOTO_DATE_FROM_KEY = 'dateFrom'
export const PHOTO_DATE_TO_KEY = 'dateTo'

export function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function collectDateStrings(value: unknown): string[] {
  if (typeof value === 'string' && value.trim())
    return [value.trim()]
  if (Array.isArray(value)) {
    return value
      .flatMap(item => collectDateStrings(item))
      .filter(Boolean)
  }

  return []
}

function parseMetaDate(raw: string): Date | null {
  const isoDay = raw.includes('T') || raw.includes(' ') ? raw.slice(0, 10) : raw
  const parsed = parseISO(isoDay)
  if (isValid(parsed))
    return parsed
  if (/^\d{4}$/.test(isoDay)) {
    const yearOnly = parseISO(`${isoDay}-01-01`)

    return isValid(yearOnly) ? yearOnly : null
  }

  return null
}

function formatDisplayDate(date: Date): string {
  return format(date, 'dd/MM/yyyy')
}

/** Compact label: single day, or from–to range from photo metadata. */
export function photoDateLabel(metaDataChunk?: string | null): string {
  if (!metaDataChunk?.trim())
    return ''

  try {
    const parsed = JSON.parse(metaDataChunk)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return ''

    const fromDates = collectDateStrings((parsed as Record<string, unknown>)[PHOTO_DATE_FROM_KEY])
      .map(parseMetaDate)
      .filter((d): d is Date => d != null)

    const toDates = collectDateStrings((parsed as Record<string, unknown>)[PHOTO_DATE_TO_KEY])
      .map(parseMetaDate)
      .filter((d): d is Date => d != null)

    const all = [...fromDates, ...toDates]
    if (all.length === 0)
      return ''

    const earliest = (fromDates.length ? fromDates : all)
      .reduce((a, b) => (a.getTime() <= b.getTime() ? a : b))

    const latest = (toDates.length ? toDates : all)
      .reduce((a, b) => (a.getTime() >= b.getTime() ? a : b))

    const from = formatDisplayDate(earliest)
    const to = formatDisplayDate(latest)

    if (from !== to)
      return `${from} – ${to}`

    return from
  }
  catch {
    return ''
  }
}

/** Earliest/latest capture dates across photo/video metadata chunks. */
export function albumDateRangeFromMedia(
  media: Array<{ metaDataChunk?: string | null }>,
): { dateFrom: Date | null; dateTo: Date | null } {
  let dateFrom: Date | null = null
  let dateTo: Date | null = null

  for (const item of media) {
    if (!item.metaDataChunk?.trim())
      continue

    try {
      const parsed = JSON.parse(item.metaDataChunk)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        continue

      const fromDates = collectDateStrings((parsed as Record<string, unknown>)[PHOTO_DATE_FROM_KEY])
        .map(parseMetaDate)
        .filter((d): d is Date => d != null)
      const toDates = collectDateStrings((parsed as Record<string, unknown>)[PHOTO_DATE_TO_KEY])
        .map(parseMetaDate)
        .filter((d): d is Date => d != null)
      const all = [...fromDates, ...toDates]
      if (!all.length)
        continue

      const itemFrom = (fromDates.length ? fromDates : all)
        .reduce((a, b) => (a.getTime() <= b.getTime() ? a : b))
      const itemTo = (toDates.length ? toDates : all)
        .reduce((a, b) => (a.getTime() >= b.getTime() ? a : b))

      if (!dateFrom || itemFrom.getTime() < dateFrom.getTime())
        dateFrom = itemFrom
      if (!dateTo || itemTo.getTime() > dateTo.getTime())
        dateTo = itemTo
    }
    catch {
      // Ignore malformed metadata on a single item.
    }
  }

  return { dateFrom, dateTo }
}

export function mergePhotoDatesIntoChunk(
  chunk: string | undefined,
  dates: { dateFrom?: Date | null; dateTo?: Date | null; singleDate?: Date | null },
): string {
  let base: Record<string, unknown> = {}
  if (chunk?.trim()) {
    try {
      const parsed = JSON.parse(chunk)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        base = { ...parsed }
    }
    catch {
      base = {}
    }
  }

  delete base[PHOTO_DATE_FROM_KEY]
  delete base[PHOTO_DATE_TO_KEY]

  if (dates.singleDate) {
    const iso = toIsoDate(dates.singleDate)

    base[PHOTO_DATE_FROM_KEY] = iso
    base[PHOTO_DATE_TO_KEY] = iso
  }
  else if (dates.dateFrom && !dates.dateTo) {
    // Folder with only From filled = single-day date
    const iso = toIsoDate(dates.dateFrom)

    base[PHOTO_DATE_FROM_KEY] = iso
    base[PHOTO_DATE_TO_KEY] = iso
  }
  else {
    if (dates.dateFrom)
      base[PHOTO_DATE_FROM_KEY] = toIsoDate(dates.dateFrom)
    if (dates.dateTo)
      base[PHOTO_DATE_TO_KEY] = toIsoDate(dates.dateTo)
  }

  return Object.keys(base).length === 0 ? '' : JSON.stringify(base)
}
