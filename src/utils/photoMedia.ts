export function extensionOf(fileName?: string | null): string {
  if (!fileName)
    return ''
  const dot = fileName.lastIndexOf('.')
  if (dot < 0)
    return ''

  return fileName.slice(dot + 1).toLowerCase()
}

export function isVideoFileName(fileName?: string | null): boolean {
  return extensionOf(fileName) === 'mp4'
}

export function mediaContentType(fileName?: string | null): string {
  const extension = extensionOf(fileName)
  if (extension === 'png')
    return 'image/png'
  if (extension === 'webp')
    return 'image/webp'
  if (extension === 'mp4')
    return 'video/mp4'

  return 'image/jpeg'
}
