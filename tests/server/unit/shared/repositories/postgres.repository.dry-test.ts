import assert from 'node:assert/strict'
import { PostgresRepository } from '../../../../../server/shared/repositories/postgres/postgres.repository.js'
import { WriteRejectedError, DuplicatePrimaryKeyError } from '../../../../../server/shared/repositories/write-errors.js'
import { contract, now, postgresFixture, type Appointment } from './postgres-test-helper.js'

async function run() {
  const { db, pool, repository, queries, releases } = await postgresFixture()
  try {
    await repository.batchAppend([
      { AppointmentID: 'c', RouteOrder: 3 },
      { AppointmentID: 'b', RouteOrder: 3 },
      {
        AppointmentID: 'a', CustomerID: '000123', AppointmentDate: '2026-04-01',
        Notes: "รถ O'Brien %_\\", Address: '{"text":"ซักผ้า","zip":"00123"}', Status: 'PENDING',
      },
      { AppointmentID: "literal' OR '1'='1", Notes: '150_\\' },
      { AppointmentID: 'case', Notes: '%_x' },
    ])
    const ids = async (sort: 'asc' | 'desc') =>
      (await repository.read({ sort: { field: 'RouteOrder', order: sort } })).map((row) => row.AppointmentID)
    assert.deepEqual(await ids('asc'), ['a', 'case', "literal' OR '1'='1", 'b', 'c'])
    assert.deepEqual(await ids('desc'), ['b', 'c', 'a', 'case', "literal' OR '1'='1"])
    assert.deepEqual(await repository.read({
      select: ['AppointmentID'], sort: { field: 'RouteOrder', order: 'asc' }, pagination: { page: 2, perPage: 2 },
    }), [{ AppointmentID: "literal' OR '1'='1" }, { AppointmentID: 'b' }])

    const needle = async (keyword: string) => repository.read({
      select: ['AppointmentID'], search: { keyword, fields: ['Notes', 'CustomerID'] },
    })
    assert.deepEqual(await needle('%_\\'), [{ AppointmentID: 'a' }])
    assert.deepEqual(await needle('obrien'), [])
    assert.deepEqual(await needle("O'B"), [])
    assert.deepEqual(await needle('O'), [{ AppointmentID: 'a' }])
    assert.deepEqual(await needle('รถ'), [{ AppointmentID: 'a' }])
    assert.deepEqual(await needle('000123'), [{ AppointmentID: 'a' }])
    assert.deepEqual(await repository.read({ where: { Notes: "' OR 1=1 --" } }), [])
    assert.deepEqual(await repository.readByKeys(['a', 'a', 'missing'], ['AppointmentDate', 'CreatedAt', 'Address']), [{
      AppointmentDate: 'Date(2026,3,1)',
      CreatedAt: 'Date(2026,3,1,0,0,0)',
      Address: '{"text":"ซักผ้า","zip":"00123"}',
    }])
    console.log('ok - sort, pagination, literal search, bound values and timezone-free reads')

    const updated = await repository.update('a', {
      AppointmentID: 'ignored', CustomerID: undefined, Address: '', Notes: null, UpdatedAt: undefined,
    })
    assert.equal(updated.CustomerID, '')
    assert.equal(updated.Address, '')
    assert.equal(updated.Notes, '')
    assert.equal(updated.AppointmentID, 'a')
    assert.equal(updated.Status, 'PENDING')
    assert.equal(updated.AppointmentDate, '2026-04-01')
    assert.equal(updated.UpdatedAt, '2026-04-01 00:00:00')
    assert.equal(updated.RouteOrder, null)
    const [stored] = await repository.readByKeys(['a'])
    assert.equal(stored.CustomerID, null)
    assert.equal(stored.Address, null)
    assert.equal(stored.Notes, null)
    assert.equal(stored.Status, 'PENDING')
    assert.deepEqual(await repository.read({ where: { AppointmentDate: "2026-0'4-01" }, select: ['AppointmentID'] }), [{ AppointmentID: 'a' }])
    await assert.rejects(repository.update('missing', { Notes: 'never' }), WriteRejectedError)
    await assert.rejects(repository.update('a', { UpdatedAt: '' }), WriteRejectedError)
    console.log('ok - update readback, clears, untouched fields, primary key and audit')

    await db.exec('ALTER TABLE app_data."Appointments" ADD CHECK ("RouteOrder" >= 0)')
    const before = await repository.readByKeys(['b', 'c'], ['RouteOrder'])
    await assert.rejects(repository.updateMany([
      { keyValue: 'c', patch: { RouteOrder: -1 } },
      { keyValue: 'b', patch: { RouteOrder: 10 } },
    ]), WriteRejectedError)
    assert.equal(releases.at(-1), false)
    assert.deepEqual(await repository.readByKeys(['b', 'c'], ['RouteOrder']), before)
    const beforeBatch = queries.length
    assert.deepEqual((await repository.updateMany([
      { keyValue: 'c', patch: { RouteOrder: 1 } },
      { keyValue: 'b', patch: { RouteOrder: 2 } },
    ])).map((row) => row.AppointmentID), ['c', 'b'])
    assert.deepEqual(queries.slice(beforeBatch).filter(({ text }) => text.startsWith('UPDATE')).map(({ values }) => values[0]), ['b', 'c'])
    const noAudit = new PostgresRepository<Appointment>({ contract: { ...contract, audit: {} }, pool: () => pool, now })
    await assert.rejects(noAudit.updateMany([{ keyValue: 'b', patch: { AppointmentID: 'ignored' } }]), WriteRejectedError)
    assert.deepEqual((await noAudit.updateMany([
      { keyValue: 'c', patch: {} }, { keyValue: 'b', patch: { RouteOrder: 2 } },
    ])).map((row) => row.AppointmentID), ['c', 'b'])
    await assert.rejects(repository.updateMany([
      { keyValue: 'b', patch: {} }, { keyValue: ' b ', patch: {} },
    ]), WriteRejectedError)
    await assert.rejects(repository.batchAppend([{ AppointmentID: 'new' }, { AppointmentID: 'a' }]), DuplicatePrimaryKeyError)
    await assert.rejects(repository.batchAppend([{ AppointmentID: 'new' }, { AppointmentID: ' new ' }]), DuplicatePrimaryKeyError)
    assert.deepEqual(await repository.readByKeys(['new']), [])
    await assert.rejects(repository.append({}), WriteRejectedError)
    await assert.rejects(repository.delete('a', 'staff'), /not supported/)
    const canDelete = new PostgresRepository<Appointment>({
      contract: { ...contract, writes: { ...contract.writes, delete: true } }, pool: () => pool, now,
    })
    assert.equal((await canDelete.delete("literal' OR '1'='1", 'staff')).AppointmentID, "literal' OR '1'='1")
    assert.equal((await canDelete.delete('a', 'staff')).AppointmentDate, 46113)
    await assert.rejects(canDelete.delete('missing', 'staff'), WriteRejectedError)
    console.log('ok - ordered batches, rollback, duplicate keys, delete capability and serial readback')

    const column = 'Notes"; DROP TABLE "Appointments"; --'
    const badInput = { [column]: 'bad' } as Partial<Appointment>
    const badFilter = { [column]: null } as Partial<Appointment>
    const queryCount = queries.length
    for (const attempt of [
      () => repository.read({ where: badFilter }),
      () => repository.read({ select: [column] }),
      () => repository.read({ sort: { field: column, order: 'asc' } }),
      () => repository.read({ search: { keyword: '', fields: [column] } }),
      () => repository.update('b', badInput),
      () => repository.updateMany([{ keyValue: 'b', patch: badInput }]),
      () => repository.append({ AppointmentID: 'new', ...badInput }),
    ]) {
      await assert.rejects(attempt(), /Unknown repository column/)
    }
    assert.equal(queries.length, queryCount)
    assert.deepEqual(await repository.readByKeys(['b'], ['RouteOrder']), [{ RouteOrder: 2 }])
    console.log('ok - unknown identifiers rejected before querying')
    console.log('passed - 4 Postgres repository dry-test groups')
  } finally {
    await db.close()
  }
}

run().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
