<script setup lang="ts">
import BottomSheet from './BottomSheet.vue'

/** 되돌리기 어려운 동작 앞에 띄우는 확인 시트. 닫기·배경·Esc는 모두 취소와 같다. */
const props = withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    confirmLabel: string
    cancelLabel?: string
    /** 처리 중에는 다시 누르거나 닫을 수 없다 */
    pending?: boolean
    error?: string | null
  }>(),
  { subtitle: undefined, cancelLabel: '취소', pending: false, error: null },
)
const emit = defineEmits<{ confirm: []; close: [] }>()

function close() {
  if (!props.pending) emit('close')
}
</script>

<template>
  <BottomSheet :title="title" :subtitle="subtitle" @close="close">
    <div v-if="$slots.default" class="text"><slot /></div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #footer>
      <button type="button" class="danger" :disabled="pending" @click="emit('confirm')">{{ confirmLabel }}</button>
      <button type="button" class="secondary" :disabled="pending" @click="close">{{ cancelLabel }}</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.text {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-sub);
}
.error {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
}
button {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
}
button:disabled {
  opacity: 0.5;
}
.danger {
  background: var(--color-danger);
  color: #fff;
}
.secondary {
  background: var(--color-bg);
}
</style>
