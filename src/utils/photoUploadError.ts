export function photoUploadErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object')
    return 'Upload failed. Please try again.'

  if ('code' in error && (error as { code?: string }).code === 'ECONNABORTED')
    return 'Upload timed out. Try a smaller folder, or upload again.'

  if (!('response' in error)) {
    if ('message' in error && typeof (error as { message?: unknown }).message === 'string')
      return (error as { message: string }).message

    return 'Network error during upload. The request may have been blocked before reaching the server.'
  }

  const response = (error as {
    response?: {
      status?: number
      data?: { errorName?: string; errorMessage?: string; message?: string } | string
    }
  }).response

  if (response?.status === 413)
    return 'Upload too large for a proxy in front of the server. Photos are sent in smaller batches automatically — try again, or upload a smaller set.'

  if (response?.status === 401)
    return 'Session expired during upload. Sign in again, then re-upload the folder — existing photos are skipped.'

  if (response?.status === 504 || response?.status === 502)
    return 'Upload gateway timed out. Try fewer photos at once.'

  const data = response?.data
  if (typeof data === 'string' && data.trim()) {
    if (data.toLowerCase().includes('request entity too large'))
      return 'Upload too large for a proxy in front of the server. Photos are sent in smaller batches automatically — try again, or upload a smaller set.'

    return data.slice(0, 200)
  }

  if (data && typeof data === 'object')
    return data.errorName || data.message || data.errorMessage || 'Upload failed. Please try again.'

  if (response?.status)
    return `Upload failed (HTTP ${response.status}).`

  return 'Upload failed. Please try again.'
}
