export function isProjectFirebaseStorageUrl(value: string, projectId: string): boolean {
  if (!projectId) return false
  try {
    const url = new URL(value)
    const bucket = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/.+/)?.[1]
    return url.protocol === 'https:' && url.host === 'firebasestorage.googleapis.com'
      && !url.username && !url.password
      && (bucket === `${projectId}.firebasestorage.app` || bucket === `${projectId}.appspot.com`)
  } catch {
    return false
  }
}
