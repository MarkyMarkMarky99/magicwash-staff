const { getJobTicketsRepository } = await import('../../server/sheets/JobTickets/JobTickets.repository.js')
const ids = ['WSH', 'IRN', 'PCK'].flatMap(p => ['TEST0001', 'TEST0002', 'TEST0003'].map(t => `${p}-6dc8190f-${t}-${p}-STANDARD`))
await getJobTicketsRepository().updateMany(ids.map(keyValue => ({ keyValue, patch: { status: 'Cancelled', updated_by: 'AI' } as const })))
console.log('restored')
