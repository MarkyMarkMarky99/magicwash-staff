import assert from 'node:assert/strict'
import { can } from '@shared/permissions/permission-table'
import { runStartupPreloads, type StartupPreloaders } from '@/app/startup-preloads'

function preloadsFor(role: string | null): string[] {
  const started: string[] = []
  const track = (name: string) => () => { started.push(name) }
  const preloaders: StartupPreloaders = {
    appointments: track('appointments'),
    customers: track('customers'),
    staffDirectory: track('staffDirectory'),
    staffRoster: track('staffRoster'),
    priceList: track('priceList'),
  }
  runStartupPreloads((method, path) => can(role, method, path), preloaders)
  return started.sort()
}

assert.deepEqual(preloadsFor('admin'), ['appointments', 'customers', 'priceList', 'staffDirectory', 'staffRoster'])
assert.deepEqual(preloadsFor('staff'), ['appointments', 'staffDirectory', 'staffRoster'], 'staff can preload both Staff reads')
assert.deepEqual(preloadsFor('intake'), ['appointments', 'customers', 'priceList', 'staffDirectory', 'staffRoster'])
assert.deepEqual(preloadsFor('customer_service'), ['appointments', 'customers', 'priceList', 'staffDirectory', 'staffRoster'])
assert.deepEqual(preloadsFor('delivery'), ['appointments', 'customers', 'staffDirectory', 'staffRoster'], 'delivery has no price list read')
assert.deepEqual(preloadsFor(null), ['staffDirectory'], 'the directory is not gated by the table')

console.log('startup preload gating dry test passed')
