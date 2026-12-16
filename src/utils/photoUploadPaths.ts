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
