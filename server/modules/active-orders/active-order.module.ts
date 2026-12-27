import { ApiHandler } from '../../shared/http/api-handler.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { ok } from '../../shared/http/response.js'
import { ActiveOrderService } from './active-order.service.js'

export function createActiveOrderRoutes(service: ActiveOrderService): GatewayModuleRoutes {
  return {
    collection: new ApiHandler({
      GET: async () => ok(await service.get()),
    }),
  }
}

export const activeOrderRoutes = createActiveOrderRoutes(new ActiveOrderService())
