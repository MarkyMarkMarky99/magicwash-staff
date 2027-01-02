<script setup>
import { computed, inject, onScopeDispose, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { invalidate } from '@/shared/api/response-cache'
import { onUserChanged } from '@/shared/api/firebase-auth'
import { useNavDrawer } from '@/shared/composables/use-nav-drawer'
import { staffRouteScopeKey, staffSignedInKey } from '@/shared/staff-session'
import { agentsUnreadKey } from '@/shared/agents-unread'
import { canKey } from '@/shared/can-check'
import { routeAllowed } from '@/shared/navigation/route-permission'

defineProps({
  open: Boolean
})
const emit = defineEmits(['sign-out'])
const { close } = useNavDrawer()

const router = useRouter()
const route = useRoute()
const signedIn = ref(false)
const staffSignedIn = inject(staffSignedInKey, ref(false))
const staffScope = inject(staffRouteScopeKey, ref(null))
const agentsUnread = inject(agentsUnreadKey, ref(0))
const can = inject(canKey, () => false)
onScopeDispose(onUserChanged((user) => { signedIn.value = user !== null }))

/** A menu entry shows only when the signed-in role may open the page behind it. */
function allowed(path) {
  return routeAllowed(can, router.resolve(path), staffScope.value)
}

const departmentEntries = [
  { path: '/wash-queue', label: 'Wash Queue', icon: 'local_laundry_service' },
  { path: '/departments/washing', label: 'Washing', icon: 'local_laundry_service' },
  { path: '/departments/drycleaning', label: 'Dry Cleaning', icon: 'dry_cleaning' },
  { path: '/departments/ironing', label: 'Ironing', icon: 'iron' },
  { path: '/departments/folding', label: 'Folding', icon: 'layers' },
  { path: '/departments/packaging', label: 'Packaging', icon: 'inventory_2' },
  { path: '/departments/logistics', label: 'Logistics', icon: 'local_shipping' },
  { path: '/stock-take', label: 'Stock-take', icon: 'inventory' },
]

const visibleDepartments = computed(() => departmentEntries.filter(({ path }) => allowed(path)))

function navigate(path) {
  // Replace the pushed menu entry so Back returns to the page beneath it.
  void router.replace(path)
}

/** Drop every cached response and reload; clearing alone does not refetch a rendered page. */
function refresh() {
  invalidate()
  window.location.reload()
}

function logout() {
  close()
  emit('sign-out')
}
</script>

<template>
  <nav
    class="absolute inset-y-0 left-0 flex h-full w-[calc(min(78%,320px)+40px)] flex-col overflow-y-auto bg-surface text-on-surface"
    :inert="!open"
    :aria-hidden="!open"
  >
      <div class="bg-primary text-on-primary flex items-center justify-between px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <span class="flex h-10 items-center text-lg font-headline font-bold tracking-tight">Menu</span>
      </div>

      <ul class="flex flex-col py-2">
        <li v-if="allowed('/')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/' ? 'text-primary font-semibold' : ''"
            @click="navigate('/')"
          >
            <span class="material-symbols-outlined">home</span>
            <span>Appointments</span>
          </button>
        </li>
        <li v-if="allowed('/customers')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/customers' ? 'text-primary font-semibold' : ''"
            @click="navigate('/customers')"
          >
            <span class="material-symbols-outlined">group</span>
            <span>Customers</span>
          </button>
        </li>
        <li v-if="allowed('/customer-link-requests')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/customer-link-requests' ? 'text-primary font-semibold' : ''"
            @click="navigate('/customer-link-requests')"
          >
            <span class="material-symbols-outlined">how_to_reg</span>
            <span>Account link requests</span>
          </button>
        </li>
        <li v-if="allowed('/orders')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path.startsWith('/orders') ? 'text-primary font-semibold' : ''"
            @click="navigate('/orders')"
          >
            <span class="material-symbols-outlined">local_laundry_service</span>
            <span>Orders</span>
          </button>
        </li>
        <li v-if="allowed('/active-orders')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/active-orders' ? 'text-primary font-semibold' : ''"
            @click="navigate('/active-orders')"
          >
            <span class="material-symbols-outlined">pending_actions</span>
            <span>Active Orders</span>
          </button>
        </li>
        <li v-if="allowed('/customer-packages')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path.startsWith('/customer-packages') ? 'text-primary font-semibold' : ''"
            @click="navigate('/customer-packages')"
          >
            <span class="material-symbols-outlined">redeem</span>
            <span>Customer packages</span>
          </button>
        </li>
        <li v-if="allowed('/invoices')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/invoices' ? 'text-primary font-semibold' : ''"
            @click="navigate('/invoices')"
          >
            <span class="material-symbols-outlined">receipt_long</span>
            <span>Invoices</span>
          </button>
        </li>
        <li v-if="allowed('/price-list')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/price-list' ? 'text-primary font-semibold' : ''"
            @click="navigate('/price-list')"
          >
            <span class="material-symbols-outlined">sell</span>
            <span>รายการราคา</span>
          </button>
        </li>
        <li v-if="allowed('/issue-reports')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path.startsWith('/issue-reports') ? 'text-primary font-semibold' : ''"
            @click="navigate('/issue-reports')"
          >
            <span class="material-symbols-outlined">bug_report</span>
            <span>แจ้งปัญหา</span>
          </button>
        </li>
        <li>
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path.startsWith('/agents') ? 'text-primary font-semibold' : ''"
            @click="navigate('/agents')"
          >
            <span class="material-symbols-outlined">smart_toy</span>
            <span>Chats</span>
            <span v-if="agentsUnread > 0" class="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-error px-1.5 text-[11px] font-bold leading-none text-on-error" :aria-label="`${agentsUnread} unread`">{{ agentsUnread > 99 ? '99+' : agentsUnread }}</span>
          </button>
        </li>
        <li v-if="staffSignedIn && allowed('/staff')">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path.startsWith('/staff') && route.path !== '/staff/me/qr' ? 'text-primary font-semibold' : ''"
            @click="navigate('/staff')"
          >
            <span class="material-symbols-outlined">badge</span>
            <span>พนักงาน</span>
          </button>
        </li>
        <li v-if="staffSignedIn">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === '/staff/me/qr' ? 'text-primary font-semibold' : ''"
            @click="navigate('/staff/me/qr')"
          >
            <span class="material-symbols-outlined">qr_code_2</span>
            <span>My QR</span>
          </button>
        </li>
      </ul>
      <template v-if="visibleDepartments.length">
      <div class="border-t border-outline-variant/20 px-5 pb-1 pt-3 font-label text-xs font-bold uppercase tracking-wider text-on-surface-variant">Departments</div>
      <ul class="flex flex-col pb-2">
        <li v-for="entry in visibleDepartments" :key="entry.path">
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            :class="route.path === entry.path ? 'text-primary font-semibold' : ''"
            @click="navigate(entry.path)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">{{ entry.icon }}</span>
            <span>{{ entry.label }}</span>
          </button>
        </li>
      </ul>
      </template>
      <ul class="mt-auto flex flex-col border-t border-outline-variant/20 py-2">
        <li>
          <button
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            @click="refresh"
          >
            <span class="material-symbols-outlined">refresh</span>
            <span>รีเฟรชข้อมูล</span>
          </button>
        </li>
        <li>
          <button
            v-if="signedIn || staffSignedIn"
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            @click="logout"
          >
            <span class="material-symbols-outlined">logout</span>
            <span>ออกจากระบบ</span>
          </button>
          <button
            v-else
            class="w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-black/5 transition-colors"
            @click="navigate('/login')"
          >
            <span class="material-symbols-outlined">login</span>
            <span>เข้าสู่ระบบ</span>
          </button>
        </li>
      </ul>
  </nav>
</template>
