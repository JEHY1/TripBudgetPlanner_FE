import { computed, ref } from 'vue'
import type { KeypadKey } from '@/shared/components/form/NumberKeypad.vue'
import { formatWon } from '@/shared/utils/format'

/** 금액 상한 (10억 미만) */
export const MAX_AMOUNT = 999_999_999

/** 키패드 금액 입력 상태 */
export function useAmountInput(initial = 0) {
  const amount = ref(initial)

  function press(key: KeypadKey) {
    if (key === 'back') {
      amount.value = Math.floor(amount.value / 10)
      return
    }
    const next = Number(`${amount.value}${key}`)
    if (next <= MAX_AMOUNT) amount.value = next
  }

  function add(delta: number) {
    amount.value = Math.min(MAX_AMOUNT, amount.value + delta)
  }

  function set(value: number) {
    amount.value = Math.max(0, Math.min(MAX_AMOUNT, value))
  }

  const text = computed(() => formatWon(amount.value))

  return { amount, text, press, add, set }
}
