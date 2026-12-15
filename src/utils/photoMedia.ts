export function extensionOf(fileName?: string | null): string {
  if (!fileName)
    return ''
  const dot = fileName.lastIndexOf('.')
  if (dot < 0)
    return ''

  return fileName.slice(dot + 1).toLowerCase()
}

export function isVideoFileName(fileName?: string | null): boolean {
  const extension = extensionOf(fileName)

  return extension === 'mp4' || extension === 'mov'
}

export function mediaContentType(fileName?: string | null): string {
  const extension = extensionOf(fileName)
  if (extension === 'png')
    return 'image/png'
  if (extension === 'webp')
    return 'image/webp'
  if (extension === 'mp4')
    return 'video/mp4'
  if (extension === 'mov')
    return 'video/quicktime'

  return 'image/jpeg'
}
