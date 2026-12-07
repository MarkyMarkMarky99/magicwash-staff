import { ApiHandler } from '../../shared/http/api-handler.js'
import { ApiError } from '../../shared/http/api-error.js'
import type { GatewayModuleRoutes } from '../../shared/http/gateway.types.js'
import { ok } from '../../shared/http/response.js'
import { authenticateStaffKey, usesStaffKey } from '../../shared/auth/staff-auth.js'
import { issueStaffKey } from '../../shared/auth/staff-credentials.js'
import { createStaffSession } from '../../shared/auth/staff-session.js'
import { createStaffService } from '../staff/staff.service.js'
import { findStaffByCardCode } from '../../shared/auth/staff-list.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import {
  authMeResponseSchema, authCardResponseSchema, authCardQuerySchema,
  authKeySessionBodySchema, authStaffKeyBodySchema,
} from '../../../contracts/auth/auth-api.schema.js'

const privateHeaders = { 'Cache-Control': 'no-store' }

export const authRoutes: GatewayModuleRoutes = {
  collection: new ApiHandler({}),
  namedItems: {
    'key-session': new ApiHandler({
      POST: async (req) => {
        const { key } = parseOrThrow(authKeySessionBodySchema, req.body)
        const { staff, keyHash } = await authenticateStaffKey(key)
        return { ...ok(await createStaffSession(staff.staffId, keyHash)), headers: privateHeaders }
      },
    }),
    'staff-key': new ApiHandler({
      POST: async (req) => {
        if (!req.staff || usesStaffKey(req.headers)) throw ApiError.unauthorized()
        const { staffId } = parseOrThrow(authStaffKeyBodySchema, req.body === undefined ? {} : req.body)
        const issuedBy = req.staff.staffId
        if (!issuedBy) throw ApiError.forbidden()
        let targetId = issuedBy
        if (staffId && staffId.toLowerCase() !== issuedBy.toLowerCase()) {
          if (req.staff.role !== 'admin') throw ApiError.forbidden()
          targetId = await createStaffService().getStaffIdForKey(staffId)
        }
        const key = await issueStaffKey(targetId, issuedBy)
        return { ...ok({ staffId: targetId, key }), headers: privateHeaders }
      },
    }),
  },
  item: new ApiHandler({
    GET: async (req) => {
      if (!req.staff) throw ApiError.unauthorized()
      if (req.params.id === 'card') {
        if (req.staff.role !== 'device' && req.staff.role !== 'admin') throw ApiError.forbidden()
        const { code } = parseOrThrow(authCardQuerySchema, req.query)
        const staff = await findStaffByCardCode(code)
        if (!staff) throw ApiError.notFound('Card not found')
        return ok(authCardResponseSchema.parse(staff))
      }
      if (req.params.id !== 'me') throw ApiError.notFound('Route not found')
      return ok(authMeResponseSchema.parse(req.staff))
    },
  }),
}
