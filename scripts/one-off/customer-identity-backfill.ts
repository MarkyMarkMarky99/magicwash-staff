import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { CustomerIdentityRepository } from '../../server/shared/repositories/customer-identity.repository.js'
import { getPostgresPool } from '../../server/shared/repositories/postgres/pool.js'

function parseBackfillArgs(args: string[]) {
  const { values, tokens } = parseArgs({
    args,
    options: {
      write: { type: 'boolean' },
      cutover: { type: 'boolean' },
      confirm: { type: 'string' },
      'confirmed-by': { type: 'string' },
    },
    tokens: true,
  })
  const names = tokens.flatMap(token => token.kind === 'option' ? [token.name] : [])
  if (names.length !== new Set(names).size) throw new Error('Backfill options may only be supplied once')
  const customerIds = values.confirm?.split(',').map(id => id.trim())
  const confirmedBy = values['confirmed-by']?.trim()
  const validId = /^[^,\s\p{Cc}]{1,128}$/u
  if (customerIds?.some(id => !validId.test(id)) || (customerIds && new Set(customerIds).size !== customerIds.length)) {
    throw new Error('--confirm requires a comma-separated list of distinct customer IDs')
  }
  if (customerIds && (!confirmedBy || !validId.test(confirmedBy))) {
    throw new Error('--confirmed-by requires a staff ID when using --confirm')
  }
  if (!customerIds && values['confirmed-by'] !== undefined) throw new Error('--confirmed-by requires --confirm')
  return { customerIds, confirmedBy, write: values.write === true, cutover: values.cutover === true }
}

export async function runCustomerIdentityBackfill(
  args: string[],
  identities: Pick<CustomerIdentityRepository, 'candidates' | 'backfill'>,
  report: (line: string) => void,
) {
  const { customerIds, ...options } = parseBackfillArgs(args)
  const candidates = await identities.candidates(customerIds)
  if (customerIds && candidates.length !== customerIds.length) {
    throw new Error('One or more confirmed customers are missing from the legacy candidate list')
  }
  for (const candidate of candidates) {
    const result = await identities.backfill(candidate, options)
    report(JSON.stringify({ customerId: candidate.customerId, ...result }))
  }
}

async function main() {
  let pool: ReturnType<typeof getPostgresPool> | undefined
  const identities = new CustomerIdentityRepository(() => pool ??= getPostgresPool())
  try {
    await runCustomerIdentityBackfill(process.argv.slice(2), identities, console.log)
  } finally {
    await pool?.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Customer identity backfill failed. Use [--write] [--cutover] [--confirm=<customerIds> --confirmed-by=<staffId>].')
    process.exitCode = 1
  })
}
