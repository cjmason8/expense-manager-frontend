/** Shared top-level folder when every path is `Folder/...`; otherwise null. */
export function commonTopLevelFolder(relativePaths: string[]): string | null {
  let shared: string | null = null
  for (const path of relativePaths) {
    const normalized = (path || '').replace(/\\/g, '/').replace(/^\/+/, '')
    const slash = normalized.indexOf('/')
    if (slash <= 0)
      return null

    const top = normalized.slice(0, slash)
    if (!shared)
      shared = top
    else if (shared !== top)
      return null
  }

  return shared
}

/**
 * Place one path under `targetFolder`. When `sharedTop` is set (folder upload),
 * that segment is stripped (`Photos-1-001/a.jpg` → `Spike/a.jpg`).
 */
export function remapPathIntoFolder(
  relativePath: string,
  targetFolder: string,
  sharedTop: string | null = null,
): string {
  const target = targetFolder.replace(/^\/+|\/+$/g, '').trim()
  let normalized = (relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (!target)
    return normalized

  if (normalized === target || normalized.startsWith(`${target}/`))
    return normalized

  if (sharedTop && normalized.startsWith(`${sharedTop}/`))
    normalized = normalized.slice(sharedTop.length + 1)

  if (!normalized)
    return `${target}/untitled`

  return `${target}/${normalized}`
}

/**
 * Remap every path under `targetFolder` (1:1 with input order).
 */
export function remapPathsIntoFolder(relativePaths: string[], targetFolder: string): string[] {
  const sharedTop = commonTopLevelFolder(relativePaths)

  return relativePaths.map(path => remapPathIntoFolder(path, targetFolder, sharedTop))
}

/** Album name safe to use as a single path segment (slashes become spaces, as on the server). */
export function pathSafeAlbumName(name: string): string {
  return (name || '').replace(/[\\/]/g, ' ').replace(/\s+/g, ' ').trim()
}

function albumBaseName(name: string): string {
  return pathSafeAlbumName(name)
    .replace(/\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}$/i, '')
    .replace(/ ?[-–—]? ?Part ?\d+$/i, '')
    .toLowerCase()
}

/**
 * Server path for a local file, or null when the job is not waiting for it.
 * The server may have put the job in a renamed album (`Asia/a.jpg` →
 * `Asia - Part 2/a.jpg`), and loose files may belong to an album job on resume.
 */
export function matchPendingJobPath(
  localPath: string,
  pendingPaths: Set<string>,
  jobFolderName?: string | null,
): string | null {
  const path = (localPath || '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (pendingPaths.has(path))
    return path
  if (!jobFolderName)
    return null

  const slash = path.indexOf('/')
  if (slash >= 0 && albumBaseName(path.slice(0, slash)) !== albumBaseName(jobFolderName))
    return null

  const candidate = `${jobFolderName}/${path.slice(slash + 1)}`

  return pendingPaths.has(candidate) ? candidate : null
}
