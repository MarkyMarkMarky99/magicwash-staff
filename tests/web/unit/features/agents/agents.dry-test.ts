import assert from 'node:assert/strict'
import { TEAM_AGENT_IDS } from '@contracts/ai-gateway/chat-api.schema'
import { staffRoleSchema } from '@contracts/staff/staff-api.schema'
import { AGENTS, agentById, agentVisibleToRole } from '../../../../../src/features/agents/agents.ts'

const visible = (role: Parameters<typeof agentVisibleToRole>[1]) => AGENTS.filter(agent => agentVisibleToRole(agent, role)).map(agent => agent.id)

assert.ok(visible('admin').includes('appointments') && visible('admin').includes('washing') && visible('admin').includes('ironing'))
assert.deepEqual(visible('staff').filter(id => ['appointments', 'washing', 'ironing'].includes(id)), ['appointments', 'washing', 'ironing'])
assert.deepEqual(visible(null).filter(id => ['appointments', 'washing', 'ironing'].includes(id)), [])
assert.equal(agentById('washing').name, 'น้องซักผ้า')
assert.equal(agentById('ironing').name, 'น้องรีดผ้า')
assert.equal(agentById('billing').name, 'น้องออกบิล')
assert.equal(agentById('billing').role, 'Billing assistant')
assert.ok(visible('admin').includes('billing'))
for (const role of ['intake', 'customer_service', 'delivery'] as const) {
  assert.deepEqual(visible(role), visible('staff'))
}
for (const role of ['staff', null] as const) assert.ok(!visible(role).includes('billing'))
assert.equal(agentById('personal').name, 'ผู้ช่วยส่วนตัว')
assert.equal(agentById('personal').role, 'My assistant')
for (const role of ['admin', 'staff', null] as const) {
  assert.ok(!visible(role).includes('personal'), 'personal is retired')
}
assert.ok(TEAM_AGENT_IDS.includes('secretary'))
assert.equal(agentById('secretary').role, 'My secretary')
for (const role of staffRoleSchema.options) {
  assert.ok(visible(role).includes('secretary'), `Secretary is available to ${role}`)
}
assert.ok(!visible(null).includes('secretary'))
console.log('agents.dry-test: OK')
