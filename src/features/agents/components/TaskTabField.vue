<script setup lang="ts">
defineProps<{
  label: string
  forId?: string
  invalid?: boolean
}>()
</script>

<template>
  <div class="tab-field" :class="{ 'is-invalid': invalid }">
    <div class="tab-field__wrap">
      <label v-if="forId" :for="forId" class="tab-field__tab">{{ label }}</label>
      <span v-else class="tab-field__tab" aria-hidden="true">{{ label }}</span>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.tab-field {
  position: relative;
  min-width: 0;
  padding-top: 14px;
  --tab-edge: var(--color-primary);
  --tab-shadow: color-mix(in srgb, var(--color-primary) 70%, black);
}

.tab-field.is-invalid {
  --tab-edge: var(--color-error);
  --tab-shadow: color-mix(in srgb, var(--color-error) 70%, black);
}

.tab-field:focus-within {
  z-index: 3;
}

.tab-field__wrap {
  position: relative;
  min-height: 47px;
  background: #fff;
  border: 2px solid var(--tab-edge);
  border-radius: 11px 15px 12px 14px;
  box-shadow: 4px 4px 0 var(--tab-shadow);
  transition: transform 160ms, box-shadow 160ms;
}

.tab-field__wrap:focus-within {
  transform: translate(-1px, -1px);
  box-shadow: 0 0 0 1px var(--tab-edge), 6px 6px 0 var(--tab-shadow);
}

.tab-field__tab {
  position: absolute;
  z-index: 2;
  left: 10px;
  top: -10px;
  margin: 0;
  padding: 3px 9px 4px;
  border-radius: 6px 8px 6px 7px;
  background: var(--tab-edge);
  color: #fff;
  font: 700 11px/1.1 var(--font-headline);
  box-shadow: 1px 1px 0 var(--tab-shadow);
  transform: rotate(-3deg);
  pointer-events: none;
}

.tab-field__wrap :slotted(input),
.tab-field__wrap :slotted(textarea) {
  display: block;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0 12px;
  color: var(--color-on-surface);
  caret-color: var(--color-primary);
  background: transparent;
  border: 0;
  border-radius: 0;
  outline: 0;
  font: 700 20px/1 var(--font-headline);
  font-variant-numeric: tabular-nums;
}

.tab-field__wrap :slotted(input) {
  height: 43px;
  appearance: none;
  -webkit-appearance: none;
}

.tab-field__wrap :slotted(textarea) {
  height: 128px;
  padding: 12px;
  font: 600 16px/1.4 var(--font-body);
  resize: none;
}

.tab-field__wrap :slotted(input[type='date']),
.tab-field__wrap :slotted(input[type='time']) {
  padding: 0 10px 0 12px;
  font: 600 16px/1 var(--font-body);
}

.tab-field__wrap :slotted(input)::placeholder,
.tab-field__wrap :slotted(textarea)::placeholder {
  color: var(--color-on-surface-variant);
  font: 500 14px/1.35 var(--font-body);
}

.tab-field__wrap :slotted(input)::-webkit-date-and-time-value {
  margin: 0;
  text-align: left;
  line-height: 43px;
}

.tab-field__wrap :deep(.form-label) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.tab-field__wrap :deep(.picker__trigger) {
  height: 43px;
  padding: 0 8px 0 12px;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  font: 700 20px/1 var(--font-headline);
}

.tab-field__wrap :deep(.picker__trigger--placeholder) {
  font: 500 14px/1 var(--font-body);
}

.tab-field__wrap :deep(.picker__trigger:focus) {
  border: 0;
  box-shadow: none;
}

.tab-field__wrap :deep(.picker__dropdown) {
  margin-top: 8px;
  margin-left: -2px;
  width: calc(100% + 4px);
}

@media (prefers-reduced-motion: reduce) {
  .tab-field__wrap {
    transition: none;
  }
}
</style>
