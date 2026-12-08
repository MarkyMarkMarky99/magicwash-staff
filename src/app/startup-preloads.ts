import type { CanCheck } from '@/shared/can-check'

/** The API read behind each preload; a role without the read skips that preload. */
export const STARTUP_PRELOAD_READS = {
  appointments: '/appointments',
  customers: '/customers',
  staffRoster: '/staff',
  priceList: '/price-list',
} as const

export interface StartupPreloaders {
  appointments: () => unknown
  customers: () => unknown
  staffDirectory: () => unknown
  staffRoster: () => unknown
  priceList: () => unknown
}

/** Starts, without waiting, every preload the signed-in role may read. The staff directory is for every role. */
export function runStartupPreloads(can: CanCheck, preloaders: StartupPreloaders): void {
  if (can('GET', STARTUP_PRELOAD_READS.appointments)) void preloaders.appointments()
  if (can('GET', STARTUP_PRELOAD_READS.customers)) void preloaders.customers()
  void preloaders.staffDirectory()
  if (can('GET', STARTUP_PRELOAD_READS.staffRoster)) void preloaders.staffRoster()
  if (can('GET', STARTUP_PRELOAD_READS.priceList)) void preloaders.priceList()
}
