<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'

export type KeypadKey = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '0' | 'back'

const KEYS: KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'back']

withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })
const emit = defineEmits<{ press: [key: KeypadKey] }>()
</script>

<template>
  <div class="keypad">
    <button
      v-for="key in KEYS"
      :key="key"
      type="button"
      class="key"
      :disabled="disabled"
      :aria-label="key === 'back' ? '한 글자 지우기' : key"
      @click="emit('press', key)"
    >
      <AppIcon v-if="key === 'back'" name="backspace" :size="26" :stroke-width="1.8" />
      <template v-else>{{ key }}</template>
    </button>
  </div>
</template>

<style scoped>
.keypad {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.key {
  height: 56px;
  border-radius: 14px;
  font-size: 24px;
  font-weight: 600;
  display: grid;
  place-items: center;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}
.key:active {
  background: var(--color-bg);
}
.key:disabled {
  opacity: 0.5;
}
/* 낮은 휴대폰: 손가락으로 누를 수 있는 44px 아래로는 줄이지 않는다 */
@media (max-width: 767px) and (max-height: 639px) {
  .key {
    height: 48px;
  }
}
@media (max-width: 767px) and (max-height: 479px) {
  .key {
    height: 44px;
  }
}
</style>
