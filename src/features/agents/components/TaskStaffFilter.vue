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
  <BaseDropdown panel-class="w-64 rounded-2xl border-2 border-primary bg-white p-1.5 shadow-lg">
    <template #trigger="{ open, toggle, setTrigger, triggerAttrs }">
      <button
        :ref="setTrigger"
        v-bind="triggerAttrs"
        type="button"
        class="mt-1 flex w-full items-center gap-0.5 text-left font-label leading-none text-[10px] font-extrabold uppercase tracking-[0.08em] text-on-surface-variant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
        aria-haspopup="listbox"
        :aria-label="`Staff filter: ${label}. Change`"
        @click="toggle"
      >
        <span class="min-w-0 truncate">{{ label }}</span>
        <span class="material-symbols-outlined shrink-0 text-[14px] leading-none transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true">expand_more</span>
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
</template>
