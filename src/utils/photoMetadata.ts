import { isValid, parseISO } from 'date-fns'
import { PHOTO_DATE_FROM_KEY, PHOTO_DATE_TO_KEY, mergePhotoDatesIntoChunk } from '@/utils/photoDates'

function collectDateStrings(value: unknown): string[] {
  if (typeof value === 'string' && value.trim())
    return [value.trim()]
  if (Array.isArray(value))
    return value.flatMap(item => collectDateStrings(item)).filter(Boolean)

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

function earliestDate(value: unknown): Date | null {
  const dates = collectDateStrings(value).map(parseMetaDate).filter((d): d is Date => d != null)
  if (!dates.length)
    return null

  return dates.reduce((a, b) => (a.getTime() <= b.getTime() ? a : b))
}

function latestDate(value: unknown): Date | null {
  const dates = collectDateStrings(value).map(parseMetaDate).filter((d): d is Date => d != null)
  if (!dates.length)
    return null

  return dates.reduce((a, b) => (a.getTime() >= b.getTime() ? a : b))
}

export const PHOTO_PLACE_KEY = 'place'
export const PHOTO_NAME_KEY = 'name'
export const PHOTO_PERSON_KEY = 'person'

const STATIC_KEYS = new Set([
  PHOTO_PLACE_KEY,
  PHOTO_NAME_KEY,
  PHOTO_PERSON_KEY,
  'event',
  PHOTO_DATE_FROM_KEY,
  PHOTO_DATE_TO_KEY,
])

export function photoDisplayName(fileName: string | undefined, metaDataChunk?: string | null) {
  const fallback = fileName?.trim() || 'Untitled'
  if (!metaDataChunk?.trim())
    return fallback

  try {
    const parsed = JSON.parse(metaDataChunk)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return fallback

    const raw = (parsed as Record<string, unknown>)[PHOTO_NAME_KEY]
    if (typeof raw === 'string' && raw.trim())
      return raw.trim()
    if (Array.isArray(raw) && raw.length > 0 && String(raw[0]).trim())
      return String(raw[0]).trim()
  }
  catch {
    return fallback
  }

  return fallback
}

/**
 * Label for a photo/video tile or title. Prefers metadata name, but when that
 * name is only the parent album identity (inherited on upload), keep fileName
 * so items in a folder stay distinguishable.
 */
export function photoMediaLabel(
  fileName: string | undefined,
  metaDataChunk?: string | null,
  albumFileName?: string | null,
  albumMetaDataChunk?: string | null,
) {
  const display = photoDisplayName(fileName, metaDataChunk)
  const original = fileName?.trim() || ''
  if (!original || display === original)
    return display

  if (albumFileName) {
    const albumName = photoDisplayName(albumFileName, albumMetaDataChunk)
    if (albumName && display.toLowerCase() === albumName.toLowerCase())
      return original
  }

  return display
}

const ALBUM_PART_SUFFIX = /\s*[-–—]?\s*Part\s*(\d+)$/i
const ALBUM_MONTH_YEAR_SUFFIX = /\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})(?:\s+\((\d+)\))?$/i

/**
 * Album tiles/dropdowns: show the metadata name, and keep a Part or month-year
 * suffix from the folder fileName so related albums stay distinct.
 */
export function photoAlbumLabel(fileName: string | undefined, metaDataChunk?: string | null) {
  const display = photoDisplayName(fileName, metaDataChunk)
  const folderName = fileName?.trim() || ''
  if (!folderName)
    return display

  const part = folderName.match(ALBUM_PART_SUFFIX)
  if (part && !new RegExp(`Part\\s*${part[1]}\\b`, 'i').test(display))
    return `${display} - Part ${part[1]}`

  const dated = folderName.match(ALBUM_MONTH_YEAR_SUFFIX)
  if (dated) {
    const suffix = dated[0].trim()
    if (!display.toLowerCase().includes(suffix.toLowerCase()))
      return `${display} ${suffix}`
  }

  return display
}

/**
 * Hover lines for an album tile: original folder name, then place and people
 * from metadata when present.
 */
export function photoAlbumHoverLines(fileName: string | undefined, metaDataChunk?: string | null): string[] {
  const lines: string[] = []
  const original = fileName?.trim()
  if (original)
    lines.push(original)

  const parsed = parsePhotoStaticMetadata(metaDataChunk)
  if (parsed.places.length)
    lines.push(`${parsed.places.length === 1 ? 'Place' : 'Places'}: ${parsed.places.join(', ')}`)
  if (parsed.people.length)
    lines.push(`People: ${parsed.people.join(', ')}`)

  return lines
}

/** e.g. "12 photos", "3 videos", "12 photos · 3 videos" */
export function folderMediaCountLabel(
  photoCount?: number | null,
  videoCount?: number | null,
): string {
  const photos = typeof photoCount === 'number' && photoCount > 0 ? photoCount : 0
  const videos = typeof videoCount === 'number' && videoCount > 0 ? videoCount : 0
  if (photos === 0 && videos === 0) {
    if (photoCount === 0 && videoCount === 0)
      return '0 photos'
    return ''
  }

  const parts: string[] = []
  if (photos > 0)
    parts.push(photos === 1 ? '1 photo' : `${photos} photos`)
  if (videos > 0)
    parts.push(videos === 1 ? '1 video' : `${videos} videos`)

  return parts.join(' · ')
}

export interface PhotoStaticMetadata {
  places?: string[]
  name?: string | null
  people?: string[]
  dateFrom?: Date | null
  dateTo?: Date | null
  singleDate?: Date | null
}

export interface ParsedPhotoStaticMetadata {
  places: string[]
  name: string
  people: string[]
  dateFrom: Date | null
  dateTo: Date | null
  extraMetaDataChunk: string
}

function parseChunk(chunk: string | undefined | null): Record<string, unknown> {
  if (!chunk?.trim())
    return {}

  try {
    const parsed = JSON.parse(chunk)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
      return { ...parsed }
  }
  catch {
    // ignore invalid JSON
  }

  return {}
}

function firstString(value: unknown): string {
  if (typeof value === 'string' && value.trim())
    return value.trim()
  if (Array.isArray(value) && value.length > 0)
    return firstString(value[0])

  return ''
}

function parseStringList(value: unknown): string[] {
  if (typeof value === 'string' && value.trim())
    return [value.trim()]
  if (Array.isArray(value)) {
    return value
      .map(item => String(item).trim())
      .filter(Boolean)
  }

  return []
}

function writeStringList(base: Record<string, unknown>, key: string, values: string[] | undefined) {
  const items = (values ?? [])
    .map(item => item.trim())
    .filter(Boolean)

  if (items.length === 1)
    base[key] = items[0]
  else if (items.length > 1)
    base[key] = items
}

/** Split a stored metaDataChunk into form fields + leftover freeform JSON. */
export function parsePhotoStaticMetadata(chunk?: string | null): ParsedPhotoStaticMetadata {
  const base = parseChunk(chunk)
  const places = parseStringList(base[PHOTO_PLACE_KEY])
  const name = firstString(base[PHOTO_NAME_KEY])
  const people = parseStringList(base[PHOTO_PERSON_KEY])
  const dateFrom = earliestDate(base[PHOTO_DATE_FROM_KEY]) ?? earliestDate(base[PHOTO_DATE_TO_KEY])
  const dateTo = latestDate(base[PHOTO_DATE_TO_KEY]) ?? latestDate(base[PHOTO_DATE_FROM_KEY])

  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(base)) {
    if (!STATIC_KEYS.has(key))
      extra[key] = value
  }

  return {
    places,
    name,
    people,
    dateFrom,
    dateTo,
    extraMetaDataChunk: Object.keys(extra).length === 0 ? '' : JSON.stringify(extra),
  }
}

export function mergePhotoStaticMetadata(
  chunk: string | undefined,
  fields: PhotoStaticMetadata,
): string {
  const withDates = mergePhotoDatesIntoChunk(chunk, {
    dateFrom: fields.dateFrom,
    dateTo: fields.dateTo,
    singleDate: fields.singleDate,
  })

  const base = parseChunk(withDates || undefined)

  delete base[PHOTO_PLACE_KEY]
  delete base[PHOTO_NAME_KEY]
  delete base.event
  delete base[PHOTO_PERSON_KEY]

  writeStringList(base, PHOTO_PLACE_KEY, fields.places)

  const name = fields.name?.trim()
  if (name)
    base[PHOTO_NAME_KEY] = name

  writeStringList(base, PHOTO_PERSON_KEY, fields.people)

  return Object.keys(base).length === 0 ? '' : JSON.stringify(base)
}
