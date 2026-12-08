import type { InjectionKey } from 'vue'

/** `can(role, method, path)` already bound to the signed-in role, provided by `App.vue`. */
export type CanCheck = (method: string, path: string) => boolean

export const canKey: InjectionKey<CanCheck> = Symbol('can')
