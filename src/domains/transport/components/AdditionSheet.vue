<script setup>
import { computed } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import { formatWon } from '@/shared/utils/format'
import { formatMonthDayWithWeekday } from '@/shared/utils/date'
import { budgetFit, sourceOf, toAdditionItems, totalOf } from '../fares'
import { LEG_NAMES, MODE_NAMES, budgetFitText, referenceText, savedText } from '../labels'

/** 교통비 예산의 전후 금액을 보여 주고 확인을 받는다. 확인하기 전에는 아무것도 바꾸지 않는다. */
const props = defineProps({
  legs: {
    type: /** @type {import('vue').PropType<{ leg: import('../labels').Leg, date: string, outsideTrip: boolean, pick: import('../fares').FarePick }[]>} */ (
      Array
    ),
    required: true,
  },
  people: { type: Number, required: true },
  budgetState: { type: /** @type {import('vue').PropType<'loading' | 'ready' | 'error'>} */ (String), required: true },
  budget: {
    type: /** @type {import('vue').PropType<import('@/domains/budget/api').BudgetSummaryDto | null>} */ (Object),
    default: null,
  },
  sending: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['close', 'confirm', 'reload'])

const items = computed(() =>
  props.legs.map((item) => ({
    ...item,
    title: [MODE_NAMES[item.pick.mode], item.pick.row?.gradeName].filter(Boolean).join(' '),
    source: sourceOf(item.pick) === 'STANDARD_FARE' ? '공식 기준 운임' : '직접 넣은 금액',
  })),
)
const total = computed(() =>
  totalOf(
    toAdditionItems(
      props.legs.map((item) => item.pick),
      props.people,
    ),
  ),
)
const before = computed(() => props.budget?.commonCosts.find((row) => row.costType === 'transport')?.plannedCost ?? null)
const fitText = computed(() => budgetFitText(budgetFit(props.budget, total.value)))
const ready = computed(() => props.budgetState === 'ready' && !!props.budget)

function close() {
  if (!props.sending) emit('close')
}
</script>

<template>
  <BottomSheet title="예산에 더하기" subtitle="확인한 뒤에만 교통비 예산이 바뀌어요." @close="close">
    <ul class="items">
      <li v-for="item in items" :key="item.leg">
        <b>{{ LEG_NAMES[item.leg] }} · {{ item.title }}</b>
        <span v-if="item.date">{{ formatMonthDayWithWeekday(item.date) }}<template v-if="item.pick.row"> · {{ item.pick.row.route }}</template></span>
        <span>{{ item.source }} {{ formatWon(item.pick.adultAmount) }} × {{ people }}명</span>
        <span v-if="item.pick.row?.basisDate" class="note">{{ referenceText(item.pick.row.basisDate) }}</span>
        <span v-if="item.pick.row?.savedAt" class="note">{{ savedText(item.pick.row.savedAt) }}</span>
        <span v-if="item.outsideTrip" class="note">여행 기간 밖의 날짜예요. 여행 날짜는 바뀌지 않아요.</span>
      </li>
    </ul>

    <dl class="amounts" aria-live="polite">
      <div>
        <dt>더할 금액</dt>
        <dd>{{ formatWon(total) }}</dd>
      </div>
      <div v-if="ready" class="change">
        <dt>교통비</dt>
        <dd>
          {{ before === null ? '미정' : formatWon(before) }} <span aria-hidden="true">→</span
          ><span class="sr-only">에서</span> <b>{{ formatWon((before ?? 0) + total) }}</b>
        </dd>
      </div>
    </dl>
    <p v-if="ready && fitText" class="fit">{{ fitText }}</p>
    <p v-if="budgetState === 'loading'" class="fit" role="status">지금 예산을 확인하고 있어요…</p>
    <div v-if="budgetState === 'error'" class="error" role="alert">
      최신 예산을 불러오지 못해 전후 금액을 보여 줄 수 없어요.
      <button type="button" @click="emit('reload')">다시 시도</button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="primary" :disabled="!ready || sending" @click="emit('confirm')">
        {{ sending ? '더하는 중…' : '더하기' }}
      </button>
      <button type="button" class="secondary" :disabled="sending" @click="close">취소</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.items li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-text-body);
}
.items b {
  font-size: 15px;
  color: var(--color-text);
}
.note {
  color: var(--color-notice-text);
}
.amounts {
  margin: 14px 0 0;
  padding: 12px 0 0;
  border-top: 1px solid var(--color-line);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.amounts div {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 10px;
  font-size: 15px;
}
dt {
  color: var(--color-text-muted);
}
dd {
  margin: 0;
  font-weight: 600;
}
.change dd b {
  color: var(--color-brand);
}
.fit {
  margin-top: 8px;
  font-size: 13px;
  color: var(--color-notice-text);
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
.error button {
  min-height: 44px;
  padding: 0 6px;
  font-weight: 700;
  text-decoration: underline;
}
.primary,
.secondary {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
}
.primary {
  background: var(--color-brand);
  color: #fff;
}
.primary:disabled,
.secondary:disabled {
  opacity: 0.5;
}
.secondary {
  background: var(--color-bg);
}
</style>
