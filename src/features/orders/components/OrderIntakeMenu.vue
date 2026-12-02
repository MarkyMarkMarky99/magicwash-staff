<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import CloseButton from '@/shared/components/CloseButton.vue'
import { APP_Z_INDEX_CLASS } from '@/shared/layouts/z-index'

defineProps<{ printDisabled: boolean }>()
const emit = defineEmits<{ printTags: [], cancelOrder: [] }>()

const open = ref(false)
const trigger = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const position = ref<{ left: string, top: string }>({ left: '0px', top: '0px' })

function toggle(): void {
  if (!open.value) {
    const rect = trigger.value?.getBoundingClientRect()
    if (!rect) return
    position.value = { left: `${Math.max(8, rect.left)}px`, top: `${rect.bottom + 12}px` }
  }
  open.value = !open.value
}

function close(): void {
  open.value = false
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target as Node
  if (trigger.value?.contains(target) || panel.value?.contains(target)) return
  open.value = false
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') open.value = false
}

function choose(action: 'printTags' | 'cancelOrder'): void {
  open.value = false
  if (action === 'printTags') emit('printTags')
  else emit('cancelOrder')
}

watch(open, (isOpen, _, onCleanup) => {
  if (!isOpen) return
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('keydown', onKeyDown)
  window.addEventListener('scroll', close, true)
  window.addEventListener('resize', close)
  onCleanup(() => {
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('scroll', close, true)
    window.removeEventListener('resize', close)
  })
})

onBeforeUnmount(() => { open.value = false })
</script>

<template>
  <div class="flex-none">
    <!-- The close button's own container (icon hidden, minis in its slot), so size, outline, shadow and tilt match it. -->
    <div ref="trigger" class="menu-trigger">
      <CloseButton tone="onDark" icon="more_vert" label="Order menu" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
        <span class="minis" aria-hidden="true"><span /><span /><span /></span>
      </CloseButton>
    </div>
    <Teleport to="body">
      <Transition name="order-menu">
        <div v-if="open" ref="panel" class="menu" :class="APP_Z_INDEX_CLASS.dropdown" :style="position" role="menu" aria-label="Order menu">
          <button type="button" role="menuitem" class="row" :disabled="printDisabled" @click="choose('printTags')">
            <span class="row__icon"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">print</span></span>
            <b class="text-sm font-extrabold">Print tags</b>
          </button>
          <button type="button" role="menuitem" class="row row--danger" @click="choose('cancelOrder')">
            <span class="row__icon"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">cancel</span></span>
            <b class="text-sm font-extrabold">Cancel order</b>
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.menu-trigger :deep(.material-symbols-outlined) {
  display: none;
}

.menu-trigger :deep(.sticker-button) {
  width: 32px;
  border-radius: 10px;
}

.minis {
  display: flex;
  flex-direction: column;
  gap: 3px;
  transform: rotate(7deg);
}

.minis span {
  width: 7px;
  height: 7px;
  border: 1px solid var(--color-primary);
  border-radius: 2.5px;
  background: var(--color-lime);
  box-shadow: 1px 1px 0 color-mix(in srgb, var(--color-primary) 70%, black);
  transform: rotate(-7deg);
}

.menu {
  position: fixed;
  width: 200px;
  overflow: hidden;
  border: 2px solid var(--color-primary);
  border-radius: 16px;
  background: white;
  color: var(--color-on-surface);
  box-shadow: 4px 4px 0 color-mix(in srgb, var(--color-primary) 70%, black);
  transform-origin: top left;
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 14px;
  border-top: 1px solid var(--color-outline-variant);
  text-align: left;
}

.row:first-child {
  border-top: 0;
}

.row:active:not(:disabled) {
  background: var(--color-surface-container-low);
}

.row:focus-visible {
  outline: 2px solid var(--color-lime);
  outline-offset: -2px;
}

.row:disabled {
  opacity: .5;
}

.row__icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  background: var(--color-secondary-container);
  color: var(--color-on-secondary-container);
}

.row--danger {
  color: var(--color-error);
}

.row--danger .row__icon {
  background: var(--color-error-container);
  color: var(--color-on-error-container);
}

.order-menu-enter-active,
.order-menu-leave-active {
  transition: transform 150ms ease-out, opacity 150ms ease-out;
}

.order-menu-enter-from,
.order-menu-leave-to {
  opacity: 0;
  transform: scale(.6);
}

@media (prefers-reduced-motion: reduce) {
  .menu-button,
  .order-menu-enter-active,
  .order-menu-leave-active {
    transition: none;
  }
}
</style>
