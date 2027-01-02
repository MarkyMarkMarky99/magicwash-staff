export function sqlState(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'no code'
}

export function isServerRejection(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error) || typeof error.code !== 'string') return false
  if (error.code === '40003' || error.code.startsWith('08') || /^57P0[1-4]$/.test(error.code)) return false
  if ('severity' in error) return error.severity === 'ERROR' && /^[0-9A-Z]{5}$/.test(error.code)
  return /^\d{2}[0-9A-Z]{3}$/.test(error.code)
}
