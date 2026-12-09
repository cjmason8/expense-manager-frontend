import { mergePhotoDatesIntoChunk } from '@/utils/photoDates'

export const PHOTO_PLACE_KEY = 'place'
export const PHOTO_NAME_KEY = 'name'
export const PHOTO_PERSON_KEY = 'person'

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

export interface PhotoStaticMetadata {
  place?: string | null
  name?: string | null
  people?: string[]
  dateFrom?: Date | null
  dateTo?: Date | null
  singleDate?: Date | null
}

function parseChunk(chunk: string | undefined): Record<string, unknown> {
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

  const place = fields.place?.trim()
  if (place)
    base[PHOTO_PLACE_KEY] = place

  const name = fields.name?.trim()
  if (name)
    base[PHOTO_NAME_KEY] = name

  const people = (fields.people ?? [])
    .map(person => person.trim())
    .filter(Boolean)

  if (people.length === 1)
    base[PHOTO_PERSON_KEY] = people[0]
  else if (people.length > 1)
    base[PHOTO_PERSON_KEY] = people

  return Object.keys(base).length === 0 ? '' : JSON.stringify(base)
}
