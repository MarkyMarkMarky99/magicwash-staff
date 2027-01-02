import assert from 'node:assert/strict'
import { SqlBuilder, transactionQueries } from '../../../../../server/shared/repositories/postgres/sql-builder.js'
import type { TableContract } from '../../../../../server/shared/repositories/table-repository.js'

type Row = { 'Key"Part': string; 'date': string; 'body': string }

const builder = new SqlBuilder<Row>({
  schema: 'schema"quoted',
  table: 'table"quoted',
  primaryKey: 'Key"Part',
  columns: { 'Key"Part': 'text', date: 'date', body: 'text' },
  writes: { append: true, update: true, delete: true },
} satisfies TableContract<Row>)

const read = builder.read({
  id: "O'B",
  where: { 'Key"Part': 'override me', date: '2026-04-01', body: '' },
  select: ['date'],
  search: { keyword: "'%_\\", fields: ['body', 'Key"Part'] },
  sort: { field: 'date', order: 'desc' },
  pagination: { page: 3, perPage: 4 },
})
assert.deepEqual(read, {
  text: 'SELECT t."date"::text AS "date" FROM "schema""quoted"."table""quoted" AS t'
    + ' WHERE t."Key""Part" = $1 AND t."date" = $2 AND (strpos(t."body"::text, $3) > 0 OR strpos(t."Key""Part"::text, $3) > 0)'
    + ' ORDER BY t."date" DESC NULLS LAST, t."Key""Part" ASC LIMIT $4 OFFSET $5',
  values: ['OB', '2026-04-01', '%_\\', 4, 8],
})
assert.deepEqual(builder.readByKeys(["O'B", 'c'], ['body']), {
  text: 'SELECT t."body" FROM "schema""quoted"."table""quoted" AS t WHERE t."Key""Part" = ANY($1)',
  values: [['OB', 'c']],
})

const value = "'; --"
assert.deepEqual(builder.insert([{ 'Key"Part': 'k', date: null, body: value }]), {
  text: 'INSERT INTO "schema""quoted"."table""quoted" ("Key""Part", "date", "body") VALUES ($1, $2, $3)',
  values: ['k', null, value],
})
const update = builder.update(' k ', { body: value })
assert.match(update.text, /SET "body" = \$2 /)
assert.match(update.text, /RETURNING t\."Key""Part", t\."date"::text AS "date"/)
assert.equal(update.values[0], 'k')
assert.equal(update.values[1], value)
assert.equal(update.text.includes(value), false)
assert.match(builder.update('k', {}).text, /^SELECT /)
assert.match(builder.delete('k').text, /^DELETE .*RETURNING/)
assert.deepEqual(Object.values(transactionQueries).map(({ text }) => text), ['BEGIN', 'COMMIT', 'ROLLBACK'])

assert.throws(() => builder.read({ where: { constructor: '' } as Partial<Row> }), /Unknown repository column/)
assert.throws(() => builder.read({ sort: { field: 'body', order: 'desc; --' as 'desc' } }), /Invalid repository sort/)
assert.throws(() => builder.read({ pagination: { page: 2, perPage: Infinity } }), /Invalid repository pagination/)
assert.throws(() => builder.readByKeys(['k'], ['bad' as 'body']), /Unknown repository column/)
assert.throws(() => builder.insert([{ bad: 1 }]), /Unknown repository column/)
assert.throws(() => builder.update('k', { bad: 1 }), /Unknown repository column/)
console.log('passed - SQL builder dry tests')
