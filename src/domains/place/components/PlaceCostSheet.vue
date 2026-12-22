<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import PeopleStepper from '@/shared/components/form/PeopleStepper.vue'
import { budgetErrorMessage } from '@/domains/budget/errors'
import { budgetFit } from '@/domains/transport/fares'
import { budgetFitText } from '@/domains/transport/labels'
import { MAX_PEOPLE } from '@/domains/transport/composables/useTransportPlan'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ApiError } from '@/shared/api/client'
import { MAX_AMOUNT } from '@/shared/composables/useAmountInput'
import { useToast } from '@/shared/composables/useToast'
import { formatNumber, formatWon } from '@/shared/utils/format'
import { costText, isResultUnknown } from '../placeCost'

/**
 * 담은 장소 하나의 예상 비용을 정한다. 읽어 낸 금액은 입력칸에 채우기만 하고,
 * 사용자가 전후 금액을 확인하고 눌러야 저장한다. 저장하면 더하지 않고 바꾼다.
 */
const props = defineProps({
  place: {
    type: /** @type {import('vue').PropType<import('@/domains/place/types').SavedPlace>} */ (Object),
    required: true,
  },
  /** 상세를 받지 못했으면 null. 이때는 직접 입력만 한다. */
  fee: {
    type: /** @type {import('vue').PropType<import('../placeCost').PlaceFee | null>} */ (Object),
    default: null,
  },
  /** 방금 담고 이어서 정하는 중인지 */
  justAdded: { type: Boolean, default: false },
})
const people = defineModel('people', { type: Number, required: true })
const emit = defineEmits(['saved', 'close'])

const tripStore = useTripStore()
const { current } = storeToRefs(tripStore)
const toast = useToast()

/* ---------- 1명 금액 ---------- */

/** null이면 아직 정하지 않은 것이다. 0원(무료)과 다르다. */
const amount = ref(/** @type {number | null} */ (null))
const touched = ref(false)
// 요금 안내가 늦게 오면 그때 채운다. 이미 고르거나 입력한 금액은 건드리지 않는다.
watch(
  () => props.fee?.suggestedAmount ?? null,
  (suggested) => {
    if (!touched.value) amount.value = suggested
  },
  { immediate: true },
)
const amountText = computed(() => (amount.value === null ? '' : formatNumber(amount.value)))
const suggestions = computed(() => props.fee?.suggestions ?? [])

/** @param {number | null} value */
function setAmount(value) {
  touched.value = true
  amount.value = value
}

/** @param {Event} event */
function onInput(event) {
  const input = /** @type {HTMLInputElement} */ (event.target)
  const digits = input.value.replace(/[^0-9]/g, '')
  setAmount(digits ? Math.min(MAX_AMOUNT, Number(digits)) : null)
  // 숫자가 아닌 글자만 고쳤으면 값이 같아 화면이 다시 그려지지 않는다.
  input.value = amountText.value
}

/* ---------- 전후 금액 ---------- */

const budgetState = ref(/** @type {'loading' | 'ready' | 'error'} */ ('loading'))
/** 예산과 함께 읽은 값이라 `If-Match`로 보내는 버전과 짝이 맞는다. */
const row = computed(() => current.value.budget?.places.find((item) => item.tripPlaceId === props.place.id) ?? null)
const ready = computed(() => budgetState.value === 'ready' && !!row.value)
const before = computed(() => row.value?.plannedCost ?? null)
const total = computed(() => (amount.value === null ? null : amount.value * people.value))
const added = computed(() => (total.value === null ? 0 : total.value - (before.value ?? 0)))
const fitText = computed(() => (total.value === null ? '' : budgetFitText(budgetFit(current.value.budget, added.value))))

async function reloadBudget() {
  budgetState.value = 'loading'
  try {
    await tripStore.refreshBudget()
    budgetState.value = 'ready'
  } catch {
    budgetState.value = 'error'
  }
}
onMounted(reloadBudget)

/* ---------- 저장 ---------- */

const saving = ref(false)
const error = ref('')
const keptText = computed(() => (props.justAdded ? '내 여행에 담겼어요. ' : ''))

/** @param {number} cost */
function finish(cost) {
  toast.show(`예상 비용을 ${costText(cost)}으로 정했어요.`)
  emit('saved')
}

async function save() {
  const budget = current.value.budget
  const cost = total.value
  if (!ready.value || !budget || cost === null || saving.value) return
  const { version } = budget
  saving.value = true
  error.value = ''
  try {
    await tripStore.setPlaceBudget(props.place.id, cost, version)
    finish(cost)
  } catch (cause) {
    await recover(cause, cost, version)
  } finally {
    saving.value = false
  }
}

/**
 * 저장하지 못했으면 장소는 담긴 채로 두고, 지금 금액을 다시 확인받는다. 자동으로 다시 저장하지 않는다.
 * @param {unknown} cause
 * @param {number} cost
 * @param {number} sentVersion
 */
async function recover(cause, cost, sentVersion) {
  if (isResultUnknown(cause)) {
    // 답만 못 받았을 수 있다. 다시 읽어 이미 바뀌었으면 저장된 것이다.
    budgetState.value = 'loading'
    const changedBefore = before.value !== cost
    try {
      await tripStore.refreshCurrent()
    } catch {
      budgetState.value = 'error'
      error.value = `${keptText.value}예상 비용을 저장했는지 확인하지 못했어요.`
      return
    }
    budgetState.value = current.value.budget ? 'ready' : 'error'
    if (changedBefore && ready.value && before.value === cost) return finish(cost)
    error.value = `${keptText.value}예상 비용은 저장하지 못했어요. 다시 저장해 주세요.`
    return
  }
  if (cause instanceof ApiError && cause.status === 412) {
    // 스토어가 여행을 다시 읽었다. 못 읽었으면 옛 금액으로 다시 확인받지 않는다.
    const fresh = current.value.budget
    budgetState.value = fresh && fresh.version !== sentVersion ? 'ready' : 'error'
    error.value = `${keptText.value}그사이 여행이나 예산이 바뀌었어요. 새 금액을 확인한 뒤 다시 저장해 주세요.`
    return
  }
  error.value = `${keptText.value}${budgetErrorMessage(cause)}`
}

function close() {
  if (!saving.value) emit('close')
}
</script>

<template>
  <BottomSheet
    :title="justAdded ? '담았어요. 예상 비용도 정할까요?' : '예상 비용 정하기'"
    :subtitle="place.name"
    @close="close"
  >
    <div class="form">
      <div v-if="suggestions.length" class="suggestions" role="group" aria-label="요금 안내에서 읽은 금액">
        <p class="hint">요금 안내에서 읽은 금액이에요. 할인 요금도 섞여 있으니 조건을 확인해 주세요.</p>
        <button
          v-for="(item, index) in suggestions"
          :key="index"
          type="button"
          :aria-pressed="amount === item.amount"
          :disabled="saving"
          @click="setAmount(item.amount)"
        >
          <span>{{ item.label ?? '금액' }}</span>
          <b>{{ item.amount === 0 ? '무료' : formatWon(item.amount) }}</b>
        </button>
      </div>
      <p v-else class="hint">읽어 낸 금액이 없어요. 공식 안내나 예매처에서 확인한 금액을 넣어 주세요. 무료면 0을 넣어 주세요.</p>

      <label class="amount">
        1명 금액
        <span class="field">
          <input
            :value="amountText"
            inputmode="numeric"
            autocomplete="off"
            placeholder="직접 입력"
            :disabled="saving"
            @input="onInput"
          />
          원
        </span>
      </label>
      <details v-if="fee?.text">
        <summary>요금 안내 원문 보기</summary>
        <p class="fee-text">{{ fee.text }}</p>
      </details>
      <PeopleStepper v-model="people" :max="MAX_PEOPLE" :disabled="saving" />
    </div>

    <dl class="amounts" aria-live="polite">
      <div>
        <dt>{{ people }}명 합계</dt>
        <dd>{{ total === null ? '금액을 넣어 주세요' : formatWon(total) }}</dd>
      </div>
      <div v-if="ready" class="change">
        <dt>예상 비용</dt>
        <dd>
          {{ costText(before) }}
          <template v-if="total !== null">
            <span aria-hidden="true">→</span><span class="sr-only">에서</span> <b>{{ costText(total) }}</b>
          </template>
        </dd>
      </div>
    </dl>
    <p v-if="ready" class="hint">지금 금액에 더하지 않고 새 금액으로 바꿔요.</p>
    <p v-if="ready && fitText" class="fit">{{ fitText }}</p>
    <p v-if="budgetState === 'loading'" class="fit" role="status">지금 예산을 확인하고 있어요…</p>
    <div v-else-if="!ready" class="error" role="alert">
      최신 예산을 불러오지 못해 전후 금액을 보여 줄 수 없어요.
      <button type="button" @click="reloadBudget">다시 시도</button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="primary" :disabled="!ready || total === null || saving" @click="save">
        {{ saving ? '저장 중…' : '예상 비용으로 저장' }}
      </button>
      <button type="button" class="secondary" :disabled="saving" @click="close">{{ justAdded ? '나중에 정하기' : '취소' }}</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.hint {
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.suggestions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.suggestions button {
  min-height: 48px;
  padding: 8px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  border-radius: 14px;
  background: var(--color-bg);
  font-size: 14px;
  line-height: 1.4;
  text-align: left;
}
.suggestions button b {
  flex: none;
}
.suggestions button[aria-pressed='true'] {
  background: var(--color-brand-soft);
  box-shadow: inset 0 0 0 2px var(--color-brand);
}
.amount {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 15px;
}
.field input {
  flex: 1;
  height: 48px;
  padding: 0 14px;
  border: 1px solid var(--color-line);
  border-radius: 14px;
  background: var(--color-surface);
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text);
}
summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-brand);
  cursor: pointer;
}
.fee-text {
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--color-surface-sub);
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-line;
}
.amounts {
  margin: 14px 0 6px;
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
