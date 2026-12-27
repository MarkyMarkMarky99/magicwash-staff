<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import BaseBadge from '@/shared/components/BaseBadge.vue'
import { serviceTypeLabelEn } from '@/shared/utils/service-type-labels'
import { formatSheetDate } from '@/shared/utils/sheet-date'
import type { ActiveOrderDto } from '@/data/active-orders/active-order.service'
import { dueBadge, progressFigure, STAGE_PRESENTATION } from '../active-order-view'

const props = defineProps<{
  order: ActiveOrderDto
  customerLabel: string
  today: string
}>()

const figure = computed(() => progressFigure(props.order))
const stage = computed(() => STAGE_PRESENTATION[props.order.stage])
const badge = computed(() => dueBadge(props.order.dueDate, props.today))
const meta = computed(() => [
  props.order.orderNumber,
  serviceTypeLabelEn(props.order.serviceType),
  props.order.quantity === null ? '' : `${props.order.quantity} pcs`,
].filter(Boolean).join(' · '))
</script>

<template>
  <li>
    <RouterLink
      :to="{ name: 'order-detail', params: { orderId: order.orderId } }"
      class="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[14px] bg-white px-3 py-2.5 shadow-[0_1px_0_rgba(7,63,56,0.05)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
    >
      <span class="flex flex-col items-center justify-center self-stretch border-r border-outline-variant pr-2 text-primary">
        <template v-if="figure.kind === 'jobs'">
          <span class="whitespace-nowrap font-headline font-extrabold leading-none tabular-nums" :class="figure.sizeClass">{{ figure.text }}</span>
          <span class="mt-1.5 font-label text-[10px] font-medium leading-none text-on-surface-variant">jobs</span>
        </template>
        <span v-else-if="figure.kind === 'ready'" class="material-symbols-outlined text-[28px] text-success" aria-hidden="true">check</span>
        <span v-else class="font-headline text-[36px] font-extrabold leading-none text-on-surface-variant opacity-60" aria-hidden="true">–</span>
      </span>
      <span class="min-w-0">
        <span class="block truncate font-body text-sm font-extrabold">{{ customerLabel }}</span>
        <span class="mt-1 flex items-center gap-1.5">
          <span class="font-label text-[10px] font-extrabold uppercase" :class="stage.tone">{{ stage.label }}</span>
          <BaseBadge v-if="order.dryCleaning" label="Dry cleaning" uppercase />
        </span>
        <span class="mt-1 block truncate font-label text-[11px] text-on-surface-variant">{{ meta }}</span>
      </span>
      <span class="flex flex-col items-end gap-1">
        <span class="whitespace-nowrap font-label text-[11px] font-bold tabular-nums text-on-surface-variant">{{ order.dueDate ? formatSheetDate(order.dueDate) : '–' }}</span>
        <BaseBadge v-if="badge" :label="badge.label" :tone="badge.tone" uppercase />
      </span>
    </RouterLink>
  </li>
</template>
