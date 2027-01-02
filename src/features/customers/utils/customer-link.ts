import { can } from '@shared/permissions/permission-table'
import { formatSheetDate, formatSheetDateTime } from '@/shared/utils/sheet-date'

const PLATFORM_LABELS: Record<string, string> = { line: 'LINE', facebook_messenger: 'Messenger' }

const ACTOR_LABELS: Record<string, string> = {
  'customer-app': 'customer registration',
  'customer-login-backfill': 'system import',
}

export const VERIFICATION_OPTIONS = [
  { value: 'called_phone', label: 'Called the number on file', icon: 'call' },
  { value: 'known_chat', label: 'Known from chat', icon: 'forum' },
] as const

export type VerificationMethod = (typeof VERIFICATION_OPTIONS)[number]['value']

export function platformLabel(platform: string): string {
  return PLATFORM_LABELS[platform] ?? platform
}

export function platformBrand(platform: string): 'line' | 'facebook' {
  return platform === 'line' ? 'line' : 'facebook'
}

export function verificationLabel(method: string): string {
  return VERIFICATION_OPTIONS.find((option) => option.value === method)?.label ?? method
}

function isoTimestamp(value: string): string {
  return value.replace(' ', 'T').replace(/(T[\d:.]+[+-]\d{2})$/, '$1:00')
}

export function linkDate(value: string): string {
  return formatSheetDate(isoTimestamp(value))
}

export function linkDateTime(value: string): string {
  return formatSheetDateTime(isoTimestamp(value)).replace(/(\d{2}:\d{2}):\d{2}$/, '$1')
}

export function linkedByLabel(actor: string, nameOf: (staffId: string) => string): string {
  return ACTOR_LABELS[actor] ?? nameOf(actor)
}

export function customerTitle(match: { customerName: string; customerCode: string }): string {
  const name = match.customerName || 'Unnamed customer'
  return match.customerCode ? `${name} (${match.customerCode})` : name
}

export function approverOptions(staff: readonly { staffId: string; name: string; role: string | null; active: boolean }[]) {
  return staff
    .filter((member) => member.active && can(member.role, 'POST', '/customer-link-requests/request/approve'))
    .map((member) => ({ value: member.staffId, label: member.name || member.staffId, description: member.staffId }))
}
