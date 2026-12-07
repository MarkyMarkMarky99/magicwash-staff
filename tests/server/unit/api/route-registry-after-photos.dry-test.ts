import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { resolveRoute } from '../../../../server/api/route-registry.js'

const routeRegistryPath = fileURLToPath(
  new URL('../../../../server/api/route-registry.ts', import.meta.url),
)
const source = readFileSync(routeRegistryPath, 'utf8')

assert.match(
  source,
  /'after-photos'\s*:\s*\(\)\s*:\s*ReturnType<RouteLoader>\s*=>\s*import\(\s*['"]\.\.\/modules\/after-photos\/after-photo\.module\.js['"]\s*\)\.then\(\(module\)\s*=>\s*module\.afterPhotoRoutes\)/,
)
assert.doesNotMatch(
  source,
  /(?:^|\n)\s*import\s+[^;\n]+from\s+['"][^'"]*after-photos\/after-photo\.module\.[jt]s['"]/
)

const resolved = await resolveRoute('after-photos')
const module = await import('../../../../server/modules/after-photos/after-photo.module.js')
assert.strictEqual(resolved, module.afterPhotoRoutes)
assert.ok(resolved.collection)
assert.ok(resolved.item)

const service = module.afterPhotoService as unknown as {
  list: (query: unknown) => Promise<unknown>
  getById: (id: string) => Promise<unknown>
  create: (payload: unknown) => Promise<unknown>
  update: (id: string, payload: unknown) => Promise<unknown>
}
const originals = {
  list: service.list, getById: service.getById, create: service.create, update: service.update,
}
service.list = async () => ({ items: [], pagination: { page: 1, perPage: 1 } })
service.getById = async () => ({ afterPhotoId: 'after-1' })
service.create = async () => ({ afterPhotoId: 'after-1' })
service.update = async () => ({ afterPhotoId: 'after-1' })

const request = (method: string, body: unknown = undefined, params: Record<string, string> = {}) => ({
  method, query: {}, body, headers: {}, staff: { staffId: 'session-staff', email: 'staff@test', name: 'Staff', role: 'staff' as const, departments: [] }, params,
})

try {
  assert.equal((await resolved.collection.handleRequest(request('GET'))).status, 200)
  const collectionPost = await resolved.collection.handleRequest(request('POST', {}))
  assert.equal(collectionPost.status, 201)
  const collectionDelete = await resolved.collection.handleRequest(request('DELETE'))
  assert.equal(collectionDelete.status, 405)
  assert.equal(collectionDelete.headers?.Allow, 'GET, POST')

  assert.equal((await resolved.item!.handleRequest(request('GET', undefined, { id: 'after-1' }))).status, 200)
  assert.equal((await resolved.item!.handleRequest(request('PATCH', {}, { id: 'after-1' }))).status, 200)
  const itemPost = await resolved.item!.handleRequest(request('POST', {}, { id: 'after-1' }))
  assert.equal(itemPost.status, 404)
  const itemDelete = await resolved.item!.handleRequest(request('DELETE', undefined, { id: 'after-1' }))
  assert.equal(itemDelete.status, 405)
  assert.equal(itemDelete.headers?.Allow, 'GET, PATCH')
} finally {
  service.list = originals.list
  service.getById = originals.getById
  service.create = originals.create
  service.update = originals.update
}

console.log('after-photos route registry dry test passed')
