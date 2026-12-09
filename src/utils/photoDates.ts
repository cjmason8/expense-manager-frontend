import { format, isValid, parseISO } from 'date-fns'

export const PHOTO_DATE_FROM_KEY = 'dateFrom'
export const PHOTO_DATE_TO_KEY = 'dateTo'

export function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function firstString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim())
    return value.trim()
  if (Array.isArray(value) && value.length > 0)
    return firstString(value[0])

  return null
}

function formatDisplayDate(iso: string): string | null {
  const parsed = parseISO(iso)
  if (!isValid(parsed))
    return null

  return format(parsed, 'dd/MM/yyyy')
}

/** Compact label: single day, or from–to range from photo metadata. */
export function photoDateLabel(metaDataChunk?: string | null): string {
  if (!metaDataChunk?.trim())
    return ''

  try {
    const parsed = JSON.parse(metaDataChunk)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return ''

    const fromRaw = firstString((parsed as Record<string, unknown>)[PHOTO_DATE_FROM_KEY])
    const toRaw = firstString((parsed as Record<string, unknown>)[PHOTO_DATE_TO_KEY])
    const from = fromRaw ? formatDisplayDate(fromRaw) : null
    const to = toRaw ? formatDisplayDate(toRaw) : null

    if (from && to && from !== to)
      return `${from} – ${to}`
    if (from)
      return from
    if (to)
      return to
  }
  catch {
    return ''
  }

  return ''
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
