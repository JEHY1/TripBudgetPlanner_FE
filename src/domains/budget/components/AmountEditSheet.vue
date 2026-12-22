<script setup lang="ts">
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import NumberKeypad from '@/shared/components/form/NumberKeypad.vue'
import { useAmountInput } from '@/shared/composables/useAmountInput'

const QUICK_ADDS = [
  { label: '+1만', value: 10_000 },
  { label: '+5만', value: 50_000 },
  { label: '+10만', value: 100_000 },
]

const props = withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    initial: number
    pending?: boolean
    saveLabel?: string
    /** 이보다 적은 금액은 저장할 수 없다 */
    minimum?: number
  }>(),
  { subtitle: undefined, saveLabel: '저장', minimum: 0 },
)
const emit = defineEmits<{ close: []; save: [amount: number] }>()

const { amount, text, press, add, set } = useAmountInput(props.initial)
</script>

<template>
  <BottomSheet :title="title" :subtitle="subtitle" @close="emit('close')">
    <!-- 금액과 함께 고를 것이 있으면 여기에 둔다 -->
    <slot />
    <div class="entry">
      <div class="amount" :class="{ empty: amount === 0 }">{{ text }}</div>
      <div class="quick no-scrollbar">
        <button v-for="q in QUICK_ADDS" :key="q.label" type="button" @click="add(q.value)">{{ q.label }}</button>
        <button type="button" @click="set(0)">초기화</button>
      </div>
      <NumberKeypad class="keypad" @press="press" />
    </div>
    <template #footer>
      <button type="button" class="save" :disabled="pending || amount < minimum" @click="emit('save', amount)">
        {{ pending ? '저장 중…' : saveLabel }}
      </button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.amount {
  font-size: min(32px, 11vw);
  font-weight: 800;
  letter-spacing: -1.2px;
  padding: 4px 0 12px;
}
.amount.empty {
  color: var(--color-text-hint);
}
.quick {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.quick button {
  min-height: 36px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  background: var(--color-bg);
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-sub);
}
.keypad {
  margin: 10px -14px 0;
}
.save {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}
.save:disabled {
  opacity: 0.5;
}

/* 200% 확대, 가로 화면: 시트 안을 스크롤해도 금액은 보이게 한다 */
@media (max-width: 767px) and (max-height: 479px) {
  .amount {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 0 0 6px;
    background: var(--color-surface);
  }
  .quick {
    align-items: flex-start;
    flex-wrap: nowrap;
    overflow-x: auto;
  }
  .quick button {
    flex: none;
  }
  .keypad {
    margin-top: 4px;
  }
  .save {
    height: 48px;
  }
}
@media (min-width: 480px) and (max-width: 767px) and (max-height: 479px) {
  .entry {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: auto 1fr;
    column-gap: 12px;
  }
  .keypad {
    grid-area: 1 / 2 / -1;
    margin: 0;
  }
}
</style>
