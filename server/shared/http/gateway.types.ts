import type { ApiHandler } from './api-handler.js'

export interface GatewayModuleRoutes {
  collection: ApiHandler
  item?: ApiHandler
  namedItems?: Record<string, ApiHandler>
  nestedItem?: { path: string; handler: ApiHandler }
  itemActions?: Record<string, { collection: ApiHandler; item?: ApiHandler }>
}

export type RouteLoader = () => Promise<GatewayModuleRoutes>
