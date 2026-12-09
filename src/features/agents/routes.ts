import type { RouteLocationRaw, RouteRecordRaw } from 'vue-router'
import { isEmployeeRole } from '@contracts/staff/staff-api.schema'
import { useAuthStore } from '@/data/auth/auth.store'
import { SECRETARY_AGENT_TARGET_ROUTE_NAME } from '@/shared/navigation/form-routes'
import { TEAM_AGENT_IDS } from './agent-chat.types'

async function adminOnly(fallback: RouteLocationRaw) {
  const authStore = useAuthStore()
  await authStore.ready()
  return authStore.isAdmin ? true : fallback
}

async function adminOrEmployee(fallback: RouteLocationRaw) {
  const authStore = useAuthStore()
  await authStore.ready()
  return authStore.isAdmin || isEmployeeRole(authStore.role) ? true : fallback
}

export const agentRoutes: RouteRecordRaw[] = [
  {
    path: '/agents/dm/:conversationId',
    name: 'direct-chat',
    component: () => import('./pages/DirectChatPage.vue'),
    meta: { parent: 'agent-list' },
    props: true,
    beforeEnter: async () => {
      const auth = useAuthStore()
      await auth.ready()
      return auth.role === 'admin' || isEmployeeRole(auth.role) ? true : { name: 'agent-list', replace: true }
    },
  },
  {
    path: '/agents',
    name: 'agent-list',
    component: () => import('./pages/AgentListPage.vue'),
  },
  {
    path: `/agents/:agentId(${TEAM_AGENT_IDS.filter((id) => id !== 'personal').join('|')})`,
    name: 'team-agent-chat',
    component: () => import('./pages/TeamAgentChatRoute.vue'),
    meta: { parent: 'agent-list' },
    props: true,
  },
  {
    path: '/agents/personal',
    redirect: { name: 'team-agent-chat', params: { agentId: 'secretary' } },
  },
  {
    path: '/agents/personal/:staffId',
    redirect: to => ({ name: SECRETARY_AGENT_TARGET_ROUTE_NAME, params: { staffId: String(to.params.staffId) } }),
  },
  {
    path: '/agents/secretary/:staffId',
    name: SECRETARY_AGENT_TARGET_ROUTE_NAME,
    component: () => import('./pages/TeamAgentChatRoute.vue'),
    meta: { parent: 'agent-list' },
    props: route => ({ agentId: 'secretary', staffId: String(route.params.staffId) }),
    beforeEnter: () => adminOnly({ name: 'team-agent-chat', params: { agentId: 'secretary' }, replace: true }),
  },
  {
    path: '/agents/personal-assignments',
    name: 'personal-assignments',
    component: () => import('./pages/PersonalAssignmentsPage.vue'),
    meta: { parent: 'agent-list' },
    beforeEnter: () => adminOrEmployee({ name: 'agent-list', replace: true }),
  },
  {
    path: '/agents/:agentId',
    name: 'agent-chat',
    component: () => import('./pages/AgentChatPage.vue'),
    meta: { parent: 'agent-list' },
    props: true,
  },
]
