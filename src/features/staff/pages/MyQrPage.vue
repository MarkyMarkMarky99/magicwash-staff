<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import AppLayout from '@/shared/layouts/AppLayout.vue'
import ConfirmOverlay from '@/shared/layouts/ConfirmOverlay.vue'
import ScrollRegion from '@/shared/components/ScrollRegion.vue'
import InlineNotice from '@/shared/components/InlineNotice.vue'
import { useAuthStore } from '@/data/auth/auth.store'
import { getSavedStaffKey, issueMyStaffKey } from '@/data/auth/staff-key.service'
import { staffKeyQrSvg } from '../utils/staff-key-qr'

defineOptions({ name: 'MyQrPage' })

const authStore = useAuthStore()
const { staff, signInMethod } = storeToRefs(authStore)

const staffId = computed(() => staff.value?.staffId ?? null)
const available = computed(() => signInMethod.value === 'google' && staffId.value !== null)
const hasQr = ref(false)
const svg = ref('')
const issuing = ref(false)
const resetOpen = ref(false)
const error = ref<string | null>(null)
let drawn = 0

async function draw(key: string | null): Promise<void> {
  const request = ++drawn
  if (key === null) {
    hasQr.value = false
    svg.value = ''
    return
  }
  try {
    const markup = await staffKeyQrSvg(key)
    if (request !== drawn) return
    svg.value = markup
    hasQr.value = true
  } catch {
    if (request !== drawn) return
    hasQr.value = false
    svg.value = ''
    error.value = 'Could not draw your QR'
  }
}

function showSaved(): void {
  error.value = null
  void draw(staffId.value ? getSavedStaffKey(staffId.value) : null)
}

async function issue(): Promise<void> {
  if (issuing.value) return
  issuing.value = true
  error.value = null
  try {
    await draw(await issueMyStaffKey())
  } catch {
    error.value = 'Could not create your QR. Try again'
  } finally {
    issuing.value = false
  }
}

async function confirmReset(): Promise<void> {
  resetOpen.value = false
  await issue()
}

watch(staffId, showSaved)
onMounted(() => {
  void authStore.ready()
  showSaved()
})
</script>

<template>
  <AppLayout>
    <ScrollRegion as="main" class="bg-surface px-5 pb-10 pt-6 font-body text-on-surface">
      <div class="mx-auto flex w-full max-w-sm flex-col items-center gap-5 text-center">
        <h1 class="font-headline text-2xl font-bold text-primary">My QR</h1>

        <p v-if="!available" class="text-sm text-on-surface-variant">Sign in with Google on your own phone to get your QR</p>

        <template v-else>
          <div v-if="hasQr" class="flex w-full flex-col items-center gap-3">
            <div
              class="aspect-square w-full max-w-[18rem] min-w-[15rem] overflow-hidden rounded-2xl bg-white shadow-md [&>svg]:h-full [&>svg]:w-full"
              role="img"
              aria-label="Your staff QR"
              v-html="svg"
            />
            <p class="text-sm text-on-surface-variant">Scan at the login screen</p>
          </div>

          <template v-else>
            <p class="text-sm text-on-surface-variant">You have no QR on this device yet</p>
            <button
              type="button"
              class="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-label text-sm font-semibold text-on-primary transition-all active:scale-[0.98] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-lime"
              :disabled="issuing"
              @click="issue"
            >
              <span class="material-symbols-outlined text-[20px] leading-none" aria-hidden="true">qr_code_2</span>
              {{ issuing ? 'Creating…' : 'Create my QR' }}
            </button>
          </template>

          <InlineNotice v-if="error" tone="error" class="w-full">{{ error }}</InlineNotice>

          <button
            type="button"
            class="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-outline-variant py-3 font-label text-sm font-semibold text-on-surface transition-all active:scale-[0.98] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-lime"
            :disabled="issuing"
            @click="resetOpen = true"
          >
            <span class="material-symbols-outlined text-[20px] leading-none" aria-hidden="true">autorenew</span>
            Reset QR
          </button>
        </template>
      </div>
    </ScrollRegion>

    <ConfirmOverlay
      :open="resetOpen"
      title="Reset QR?"
      description="The old QR stops working"
      cancel-label="Cancel"
      confirm-label="Reset"
      :confirm-disabled="issuing"
      @close="resetOpen = false"
      @confirm="confirmReset"
    />
  </AppLayout>
</template>
