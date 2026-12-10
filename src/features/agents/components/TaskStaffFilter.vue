<script setup lang="ts">
import { computed } from 'vue'
import BaseDropdown from '@/shared/components/BaseDropdown.vue'

export interface TaskStaffOption {
  staffId: string
  name: string
}

const props = defineProps<{
  staffId: string | null
  options: readonly TaskStaffOption[]
  label: string
}>()
const emit = defineEmits<{ select: [staffId: string | null] }>()

const entries = computed(() => [{ staffId: null as string | null, name: 'Everyone' }, ...props.options])
</script>

<template>
  <div class="pointer-events-none absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 flex justify-center">
    <BaseDropdown panel-class="w-64 rounded-2xl border-2 border-primary bg-white p-1.5 shadow-lg">
      <template #trigger="{ open, toggle, setTrigger, triggerAttrs }">
        <button
          :ref="setTrigger"
          v-bind="triggerAttrs"
          type="button"
          class="pointer-events-auto flex h-[60px] w-[300px] max-w-[calc(100%-1.5rem)] items-center gap-2.5 rounded-2xl bg-primary px-4 font-label text-base font-bold text-on-primary shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
          aria-haspopup="listbox"
          :aria-label="`Staff filter: ${label}. Change`"
          @click="toggle"
        >
          <span class="material-symbols-outlined grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-[22px]" :class="staffId ? 'bg-lime text-primary' : 'bg-on-primary/15 text-lime'" aria-hidden="true">groups</span>
          <span class="min-w-0 flex-1 truncate text-left">{{ label }}</span>
          <span class="material-symbols-outlined shrink-0 text-[22px] transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true">expand_more</span>
        </button>
      </template>
      <template #default="{ close }">
        <ul role="listbox" aria-label="Staff">
          <li v-for="entry in entries" :key="entry.staffId ?? 'everyone'" role="option" :aria-selected="entry.staffId === staffId">
            <button
              type="button"
              class="flex min-h-11 w-full items-center gap-2 rounded-[10px] px-3 text-left font-headline text-sm font-bold text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-lime"
              :class="entry.staffId === staffId ? 'bg-lime' : 'hover:bg-surface-container'"
              @click="emit('select', entry.staffId); close()"
            >
              <span class="min-w-0 flex-1 truncate">{{ entry.name }}</span>
              <span v-if="entry.staffId === staffId" class="material-symbols-outlined text-[18px]" aria-hidden="true">check</span>
            </button>
          </li>
        </ul>
      </template>
    </BaseDropdown>
  </div>
</template>
