import assert from 'node:assert/strict'
import { AGENTS, agentById, agentVisibleToRole, agentVisibleToViewer } from '../../../../../src/features/agents/agents.ts'

const visible = (role: Parameters<typeof agentVisibleToRole>[1]) => AGENTS.filter(agent => agentVisibleToRole(agent, role)).map(agent => agent.id)

assert.ok(visible('admin').includes('appointments') && visible('admin').includes('washing') && visible('admin').includes('ironing'))
assert.deepEqual(visible('staff').filter(id => ['appointments', 'washing', 'ironing'].includes(id)), ['appointments', 'washing', 'ironing'])
assert.deepEqual(visible('device').filter(id => ['appointments', 'washing', 'ironing'].includes(id)), [])
assert.deepEqual(visible(null).filter(id => ['appointments', 'washing', 'ironing'].includes(id)), [])
assert.equal(agentById('washing').name, 'น้องซักผ้า')
assert.equal(agentById('ironing').name, 'น้องรีดผ้า')
assert.equal(agentById('billing').name, 'น้องออกบิล')
assert.equal(agentById('billing').role, 'Billing assistant')
assert.ok(visible('admin').includes('billing'))
for (const role of ['intake', 'customer_service', 'delivery'] as const) {
  assert.deepEqual(visible(role), visible('staff'))
  assert.equal(agentVisibleToViewer(agentById('secretary'), role, true), true)
  assert.equal(agentVisibleToViewer(agentById('secretary'), role, false), false)
}
for (const role of ['staff', 'device', null] as const) assert.ok(!visible(role).includes('billing'))
assert.equal(agentById('personal').name, 'ผู้ช่วยส่วนตัว')
assert.equal(agentById('personal').role, 'My assistant')
for (const role of ['admin', 'staff', 'device', null] as const) {
  assert.ok(!visible(role).includes('personal'), 'personal is retired into the Secretary')
  assert.equal(agentVisibleToViewer(agentById('personal'), role, true), false)
}
console.log('agents.dry-test: OK')

for (const role of ['admin', 'staff', 'device', null] as const) {
  for (const active of [true, false]) {
    assert.equal(agentVisibleToViewer(agentById('secretary'), role, active), active && (role === 'admin' || role === 'staff'))
    for (const agent of AGENTS.filter(agent => agent.id !== 'secretary')) {
      assert.equal(agentVisibleToViewer(agent, role, active), agentVisibleToRole(agent, role))
    }
  }
}
