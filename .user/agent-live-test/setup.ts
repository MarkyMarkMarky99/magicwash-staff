const { getJobTicketsRepository } = await import('../../server/sheets/JobTickets/JobTickets.repository.js')
const { getWorkTransactionsRepository } = await import('../../server/sheets/WorkTransactions/WorkTransactions.repository.js')
const at = '2026-11-17 08:30:00', done = '2026-11-17 09:30:00'
const id = (d: string, tag: string) => `${d === 'Washing' ? 'WSH' : d === 'Ironing' ? 'IRN' : 'PCK'}-6dc8190f-${tag}-${d === 'Washing' ? 'WSH' : d === 'Ironing' ? 'IRN' : 'PCK'}-STANDARD`
const done1 = { status: 'Completed', started_at: at, started_by: 'AI', completed_at: done, scanned_by: 'AI', updated_by: 'AI' } as const
await getJobTicketsRepository().updateMany([
  { keyValue: id('Washing', 'TEST0001'), patch: done1 },
  { keyValue: id('Washing', 'TEST0002'), patch: done1 },
  { keyValue: id('Washing', 'TEST0003'), patch: { status: 'In Progress', started_at: at, started_by: 'AI', updated_by: 'AI' } },
  ...['TEST0001', 'TEST0002', 'TEST0003'].flatMap(tag => ['Ironing', 'Packaging'].map(d => ({ keyValue: id(d, tag), patch: { status: 'Pending', updated_by: 'AI' } as const }))),
])
await getWorkTransactionsRepository().batchAppend([{ id: 'livetst1', job_ticket_id: id('Washing', 'TEST0001'), type: 'EARN', minutes: 5, notes: 'live test: agent reopen (test customer KLX)', created_by: 'AI' }])
console.log('setup done')
