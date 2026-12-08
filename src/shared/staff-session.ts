import type { InjectionKey, Ref } from 'vue'
import type { StaffRouteScope } from '@/shared/navigation/route-permission'

export const staffSignedInKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol('staff-signed-in')

export const staffRouteScopeKey: InjectionKey<Readonly<Ref<StaffRouteScope | null>>> = Symbol('staff-route-scope')
