import { createStaffService } from '../server/modules/staff/staff.service.js'

async function main() {
  const args = process.argv.slice(2)
  const apply = args.length === 1 && args[0] === '--apply'
  if (args.length && !apply) throw new Error('Only --apply is supported')

  const service = createStaffService()
  const plan = await service.planSecretaryEnablement()
  const results: { staffId: string; action: string; result: string }[] = []
  const counts = { create: 0, reactivate: 0, alreadyEnabled: 0, skipped: 0, failed: 0 }

  for (const entry of plan) {
    const { staffId, action } = entry
    if (action === 'skip') {
      counts.skipped++
      results.push({ staffId, action, result: entry.reason })
    } else if (action === 'already-enabled') {
      counts.alreadyEnabled++
      results.push({ staffId, action, result: 'unchanged' })
    } else {
      try {
        if (apply) await service.updateSecretary(staffId, { active: true })
        counts[action]++
        results.push({ staffId, action, result: apply ? 'applied' : 'planned' })
      } catch (error) {
        counts.failed++
        results.push({ staffId, action, result: error instanceof Error ? error.message : String(error) })
      }
    }
  }

  console.log(apply ? 'Apply results' : 'Dry-run plan')
  console.table(results)
  console.log(`${plan.length} staff IDs. ${apply ? 'Applied' : 'Planned'}: ${counts.create} create, ${counts.reactivate} reactivate. `
    + `${counts.alreadyEnabled} already enabled, ${counts.skipped} skipped, ${counts.failed} failed.`)
  if (counts.failed) process.exitCode = 1
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
