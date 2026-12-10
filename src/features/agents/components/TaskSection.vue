<script setup lang="ts">
import { ref } from 'vue'
import SectionHeader from '@/shared/components/SectionHeader.vue'

defineProps<{
  title: string
  subtitle: string
  collapsible?: boolean
  framed?: boolean
}>()

const collapsed = ref(false)
</script>

<template>
  <section>
    <button
      v-if="collapsible"
      type="button"
      class="block w-full px-4 pt-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-lime"
      :aria-expanded="!collapsed"
      @click="collapsed = !collapsed"
    >
      <SectionHeader :title="title" :subtitle="subtitle">
        <template #action>
          <span class="material-symbols-outlined text-[16px] text-on-surface-variant transition-transform" :class="collapsed ? '-rotate-90' : ''" aria-hidden="true">expand_more</span>
        </template>
      </SectionHeader>
    </button>
    <div v-else class="px-4 pt-3">
      <SectionHeader :title="title" :subtitle="subtitle">
        <template v-if="$slots.action" #action><slot name="action" /></template>
      </SectionHeader>
    </div>
    <ul v-show="!collapsed" class="grid" :class="framed ? 'gap-6 pb-1 pl-3 pr-4 pt-3' : 'gap-2.5 px-3'">
      <slot />
    </ul>
  </section>
</template>
