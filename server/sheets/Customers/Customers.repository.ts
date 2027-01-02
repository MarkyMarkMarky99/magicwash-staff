import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { customersDbContract, type customersRowSchema } from './Customers.db-contract.js'
import { customersTableContract } from './Customers.table-contract.js'
import { getPostgresPool } from '../../shared/repositories/postgres/pool.js'
import { PostgresRepository } from '../../shared/repositories/postgres/postgres.repository.js'
import { SheetRepository, type SheetRepositoryOptions } from '../../shared/repositories/sheet.repository.js'
import type { TableRepository } from '../../shared/repositories/table-repository.js'

type CustomersRow = z.infer<typeof customersRowSchema>

const textColumns = new Set(Object.entries(customersTableContract.columns)
  .filter(([, type]) => type === 'text').map(([column]) => column))
let repository: TableRepository<CustomersRow> | undefined

export function getCustomersRepository(): TableRepository<CustomersRow> {
  return repository ??= createCustomersRepository(process.env.CUSTOMERS_STORE)
}

export function customersStore(): string {
  return process.env.CUSTOMERS_STORE?.trim() || 'sheet'
}

export function createCustomersSheetCopy(options?: Pick<SheetRepositoryOptions, 'sheetsApiClientOptions'>): SheetRepository<CustomersRow> {
  return new SheetRepository({ ...options, contract: { ...customersDbContract, audit: undefined }, textColumns })
}

export function createCustomersRepository(store: string | undefined): TableRepository<CustomersRow> {
  const name = store?.trim() || 'sheet'
  if (name === 'supabase') return new PostgresRepository({ contract: customersTableContract, pool: getPostgresPool })
  if (name === 'sheet') return new SheetRepository({ contract: customersDbContract })
  throw new Error('CUSTOMERS_STORE must be sheet or supabase')
}

export function createCustomersTransactionRepository(transaction: Pick<PoolClient, 'query'>) {
  return new PostgresRepository<CustomersRow>({ contract: customersTableContract, pool: getPostgresPool, transaction })
}
