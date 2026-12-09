/**
 * Read capture date from image EXIF (DateTimeOriginal / DateTimeDigitized / DateTime).
 * Supports JPEG APP1 EXIF; returns null when absent or unreadable.
 */
export async function extractPhotoCaptureDate(file: File): Promise<Date | null> {
  try {
    const buffer = await file.arrayBuffer()
    return parseExifCaptureDate(new DataView(buffer))
  }
  catch {
    return null
  }
}

export function parseExifCaptureDate(view: DataView): Date | null {
  if (view.byteLength < 4)
    return null

  // JPEG SOI
  if (view.getUint8(0) !== 0xFF || view.getUint8(1) !== 0xD8)
    return null

  let offset = 2
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xFF)
      break

    const marker = view.getUint8(offset + 1)
    const size = view.getUint16(offset + 2, false)
    if (size < 2 || offset + 2 + size > view.byteLength)
      break

    // APP1
    if (marker === 0xE1) {
      const app1Start = offset + 4
      const app1Length = size - 2
      const date = parseApp1Exif(view, app1Start, app1Length)
      if (date)
        return date
    }

    // SOS — image data follows; stop scanning markers
    if (marker === 0xDA)
      break

    offset += 2 + size
  }

  return null
}

function parseApp1Exif(view: DataView, start: number, length: number): Date | null {
  if (length < 14)
    return null

  // "Exif\0\0"
  if (view.getUint8(start) !== 0x45
    || view.getUint8(start + 1) !== 0x78
    || view.getUint8(start + 2) !== 0x69
    || view.getUint8(start + 3) !== 0x66
    || view.getUint8(start + 4) !== 0x00
    || view.getUint8(start + 5) !== 0x00) {
    return null
  }

  const tiffStart = start + 6
  const byteOrder = view.getUint16(tiffStart, false)
  const littleEndian = byteOrder === 0x4949
  if (!littleEndian && byteOrder !== 0x4D4D)
    return null

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002A)
    return null

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian)
  const ifd0 = readIfd(view, tiffStart, ifd0Offset, littleEndian, length - 6)
  if (!ifd0)
    return null

  const exifOffset = ifd0.tags.get(0x8769)
  let subTags = new Map<number, number | string>()
  if (typeof exifOffset === 'number') {
    const sub = readIfd(view, tiffStart, exifOffset, littleEndian, length - 6)
    if (sub)
      subTags = sub.tags
  }

  const candidates = [
    subTags.get(0x9003), // DateTimeOriginal
    subTags.get(0x9004), // DateTimeDigitized
    ifd0.tags.get(0x0132), // DateTime
  ]

  for (const raw of candidates) {
    if (typeof raw === 'string') {
      const parsed = parseExifDateString(raw)
      if (parsed)
        return parsed
    }
  }

  return null
}

function readIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  tiffLength: number,
): { tags: Map<number, number | string> } | null {
  if (ifdOffset < 0 || ifdOffset + 2 > tiffLength)
    return null

  const entryCount = view.getUint16(tiffStart + ifdOffset, littleEndian)
  const tags = new Map<number, number | string>()
  for (let i = 0; i < entryCount; i++) {
    const entry = tiffStart + ifdOffset + 2 + i * 12
    if (entry + 12 > view.byteLength)
      break

    const tag = view.getUint16(entry, littleEndian)
    const type = view.getUint16(entry + 2, littleEndian)
    const count = view.getUint32(entry + 4, littleEndian)
    const valueOffset = entry + 8

    if (tag === 0x8769 && type === 4 && count === 1) {
      tags.set(tag, view.getUint32(valueOffset, littleEndian))
      continue
    }

    // ASCII date tags
    if ((tag === 0x0132 || tag === 0x9003 || tag === 0x9004) && type === 2 && count > 0) {
      const byteCount = count
      let dataOffset = valueOffset
      if (byteCount > 4)
        dataOffset = tiffStart + view.getUint32(valueOffset, littleEndian)

      if (dataOffset < 0 || dataOffset + byteCount > view.byteLength)
        continue

      let text = ''
      for (let b = 0; b < byteCount; b++) {
        const code = view.getUint8(dataOffset + b)
        if (code === 0)
          break
        text += String.fromCharCode(code)
      }
      tags.set(tag, text)
    }
  }

  return { tags }
}

/** EXIF dates look like "2012:11:13 14:22:01" */
export function parseExifDateString(value: string): Date | null {
  const match = /^(\d{4}):(\d{2}):(\d{2})(?:\s+\d{2}:\d{2}:\d{2})?/.exec(value.trim())
  if (!match)
    return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31)
    return null

  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day)
    return null

  return date
}
