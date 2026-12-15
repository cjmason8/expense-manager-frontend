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

  // Chromium often refuses video/quicktime; H.264 MOV usually plays as video/mp4.
  if (extension === 'mp4' || extension === 'mov')
    return 'video/mp4'

  return 'image/jpeg'
}
