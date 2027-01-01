<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import BaseBadge from '@/shared/components/BaseBadge.vue'
import PullToRefresh from '@/shared/components/PullToRefresh.vue'

const props = defineProps({
  title: { type: String, required: true },
  icon: { type: String, required: true },
  count: { type: Number, required: false },
  countLabel: { type: String, required: true },
  topDivider: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  refresh: { type: /** @type {import('vue').PropType<(() => unknown) | null>} */ (Function), default: null },
  // Without the PropType cast Vue infers string | undefined and every nullable caller fails.
  error: { type: /** @type {import('vue').PropType<string | null>} */ (String), default: null },
  empty: { type: Boolean, default: false },
  emptyText: { type: String, default: 'No items' },
  collapsible: { type: Boolean, default: false },
  defaultCollapsed: { type: Boolean, default: false },
  forceOpen: { type: Boolean, default: false },
  pullLocked: { type: Boolean, default: false },
  skeletonRows: { type: Number, default: 0 },
  skeletonAvatarClass: { type: String, default: 'w-10 h-10' },
  // Search is opt-in. Several screens render more than one ListContainer at once (the
  // appointment schedule shows four, customer detail swaps three sections), and a magnifier
  // on each of them would be nonsense -- only a page's main browse list asks for one.
  searchable: { type: Boolean, default: false },
  searchValue: { type: String, default: undefined },
  searchPlaceholder: { type: String, default: 'ค้นหา…' },
  searchDebounceMs: { type: Number, default: 300 },
  // Opt-in: pages whose search-actions open a panel in the list body must keep the row open.
  closeSearchOnOutsideClick: { type: Boolean, default: false },
})

const emit = defineEmits(['update:searchValue'])

const collapsed = ref(props.defaultCollapsed)
const searchOpen = ref(Boolean(props.searchValue))
const keywordInput = ref(props.searchValue ?? '')
let debounceTimer

watch(
  () => props.searchValue,
  (value) => {
    const keyword = value ?? ''
    if (keyword !== keywordInput.value) {
      clearTimeout(debounceTimer)
      keywordInput.value = keyword
    }
    if (keyword) searchOpen.value = true
  },
)

watch(keywordInput, (keyword) => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    if (keyword !== (props.searchValue ?? '')) emit('update:searchValue', keyword)
  }, props.searchDebounceMs)
})

onBeforeUnmount(() => clearTimeout(debounceTimer))

watch(() => props.defaultCollapsed, (value) => {
  collapsed.value = value
})

function toggleSearch() {
  searchOpen.value = !searchOpen.value
}

const searchToggleRef = ref(null)
const searchRowRef = ref(null)

function closeSearchOnOutsidePointer(event) {
  const target = event.target
  if (!(target instanceof Element)) return
  if (searchToggleRef.value?.contains(target) || searchRowRef.value?.contains(target)) return
  // BaseDropdown teleports its panel to body, so a dropdown opened from the row is outside it.
  if (target.closest('[id^="base-dropdown-"]')) return
  searchOpen.value = false
}

watch([searchOpen, () => props.closeSearchOnOutsideClick], ([open, enabled], _, onCleanup) => {
  if (!open || !enabled) return
  document.addEventListener('pointerdown', closeSearchOnOutsidePointer)
  onCleanup(() => document.removeEventListener('pointerdown', closeSearchOnOutsidePointer))
}, { immediate: true })
const headingId = computed(() =>
  `${props.title.toLowerCase().replace(/\s+/g, '-')}-heading`
)

const contentVisible = computed(() => props.forceOpen || !props.collapsible || !collapsed.value)

async function runRefresh() {
  await props.refresh?.()
}

function toggleCollapsed() {
  if (!props.collapsible) return
  collapsed.value = !collapsed.value
}

function expand() {
  collapsed.value = false
}

defineExpose({ expand })
</script>

<template>
  <section :aria-labelledby="headingId" class="bg-white w-full">
    <div
      :id="headingId"
      class="px-4 py-2 bg-surface-container-low text-primary flex items-center justify-between transition-colors"
      :class="[
        topDivider ? 'border-t border-outline-variant/30' : '',
        collapsible ? 'cursor-pointer select-none' : '',
      ]"
      @click="toggleCollapsed"
    >
      <div class="flex items-center gap-2.5">
        <span class="material-symbols-outlined text-primary text-[16px]" aria-hidden="true">{{ icon }}</span>
        <h2 class="font-headline font-bold text-[13px] tracking-tight">{{ title }}</h2>
      </div>

      <div class="flex items-center gap-2">
        <BaseBadge v-if="count !== undefined" :label="`${count} ${countLabel}`" size="sm" tone="neutral" :uppercase="true" />
        <button
          v-if="searchable"
          ref="searchToggleRef"
          type="button"
          class="-my-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
          :class="searchOpen || keywordInput ? 'bg-primary/10 text-primary' : 'text-primary hover:bg-primary/10 active:bg-primary/20'"
          :aria-label="searchOpen ? 'ปิดการค้นหา' : 'ค้นหา'"
          :aria-expanded="searchOpen"
          @click.stop="toggleSearch"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">search</span>
        </button>

        <slot name="actions" />
        <span
          v-if="collapsible"
          class="material-symbols-outlined text-primary text-[16px] transition-transform duration-200"
          :class="collapsed && !forceOpen ? '-rotate-90' : ''"
          aria-hidden="true"
        >expand_more</span>
      </div>
    </div>

    <div
      v-if="searchable && searchOpen"
      ref="searchRowRef"
      class="flex items-center gap-2 border-b border-outline-variant/20 bg-surface-container px-4 py-2"
    >
      <span class="material-symbols-outlined shrink-0 text-[18px] text-on-surface-variant" aria-hidden="true">search</span>
      <input
        :value="keywordInput" @input="keywordInput = $event.target.value"
        type="text"
        :placeholder="searchPlaceholder"
        :aria-label="searchPlaceholder"
        class="min-w-0 flex-1 bg-transparent font-body text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
      />
      <button
        v-if="keywordInput"
        type="button"
        class="material-symbols-outlined shrink-0 text-[18px] text-on-surface-variant transition-colors hover:text-on-surface"
        aria-label="ล้างคำค้นหา"
        @click="keywordInput = ''"
      >close</button>
      <slot name="search-actions" />
    </div>

    <component :is="refresh ? PullToRefresh : 'div'" v-bind="refresh ? { inline: true, refresh: runRefresh, locked: pullLocked } : {}">
    <template v-if="contentVisible">
      <slot v-if="loading" name="loading">
        <div class="divide-y divide-outline-variant/10">
          <div v-for="i in skeletonRows" :key="i" class="px-4 py-4 flex gap-3 animate-pulse">
            <div :class="[skeletonAvatarClass, 'rounded-full bg-surface-container shrink-0']" />
            <div class="flex-grow flex flex-col gap-2 justify-center">
              <div class="h-4 bg-surface-container rounded w-3/4" />
              <div class="h-3 bg-surface-container rounded w-1/2" />
            </div>
          </div>
        </div>
      </slot>

      <slot v-else-if="error" name="error">
        <p class="px-6 py-4 text-sm text-error">{{ error }}</p>
      </slot>

      <slot v-else-if="empty" name="empty">
        <p class="px-6 py-4 text-sm text-on-surface-variant italic">
          {{ emptyText }}
        </p>
      </slot>

      <div v-else class="divide-y divide-outline-variant/10">
        <slot />
      </div>
    </template>
    </component>
  </section>
</template>
