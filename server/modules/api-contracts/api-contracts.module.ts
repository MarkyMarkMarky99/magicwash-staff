import type { ZodSchema } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import { can } from '../../../shared/permissions/permission-table.js'
import { ApiError } from '../../shared/http/api-error.js'
import { ApiHandler } from '../../shared/http/api-handler.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { ok } from '../../shared/http/response.js'
import { apiCatalog } from './api-catalog.js'

function toJsonSchema(schema: ZodSchema | null) {
  return schema === null ? null : zodToJsonSchema(schema, { $refStrategy: 'none' })
}

const routes = apiCatalog.map(({ query, body, response, ...route }) => ({
  ...route,
  query: toJsonSchema(query),
  body: toJsonSchema(body),
  response: toJsonSchema(response),
}))

export const apiContractsRoutes: GatewayModuleRoutes = {
  collection: new ApiHandler({
    GET: ({ staff }) => {
      if (!staff) throw ApiError.unauthorized()

      return {
        ...ok({ routes: routes.filter(({ method, path }) => can(staff.role, method, path)) }),
        headers: { 'Cache-Control': 'no-store' },
      }
    },
  }),
}
