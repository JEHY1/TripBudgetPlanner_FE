<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import AmountEntryLayout from '@/shared/components/form/AmountEntryLayout.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import ReceivedInvitations from '@/domains/sharing/components/ReceivedInvitations.vue'
import ChatEntryCard from '@/domains/chat/components/ChatEntryCard.vue'
import LeaveConfirmSheet from '@/shared/components/overlay/LeaveConfirmSheet.vue'
import { usePinnedTrip } from '@/domains/trip/composables/usePinnedTrip'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { OWNER_ONLY_MESSAGE } from '@/domains/trip/types'
import { useAmountInput } from '@/shared/composables/useAmountInput'
import { useLeaveConfirm } from '@/shared/composables/useLeaveConfirm'
import { useStepRoute } from '@/shared/composables/useStepRoute'
import { diffDays, todaySeoulISO } from '@/shared/utils/date'
import { ApiError } from '@/shared/api/client'
import { useSessionDraft } from '@/domains/auth/composables/useSessionDraft'
import type { KeypadKey } from '@/shared/components/form/NumberKeypad.vue'

const route = useRoute()
const router = useRouter()
const tripStore = useTripStore()

const editing = computed(() => typeof route.params.tripId === 'string')
const editingTrip = computed(() => tripStore.trip)
// 일정은 시작 뒤에도 바꿀 수 있다(D4). 수정은 이름·지역 → 기간 2단계.
const totalSteps = computed(() => (editing.value ? 2 : 3))

const name = ref(editing.value ? editingTrip.value.name : '')
const regionId = ref<string | null>(editing.value ? editingTrip.value.regionId : null)
/** 수정에서 지역을 바꿨는지 가리는 기준. 바꾸지 않았으면 보내지 않아, 없어진 지역이 이름·기간 저장을 막지 않는다. */
const originalRegionId = regionId.value
/** 고치기 시작한 여행 정보. 그 사이 뒤에서 다시 읽어 바뀌었으면 덮어쓰기 전에 한 번 알린다. */
const savedInfo = () => JSON.stringify([editingTrip.value.name, editingTrip.value.regionId, editingTrip.value.startDate, editingTrip.value.endDate])
const { changed: tripChanged } = usePinnedTrip()
let openedInfo = savedInfo()
const startDate = ref(editing.value ? editingTrip.value.startDate : todaySeoulISO())
const endDate = ref(editing.value ? editingTrip.value.endDate : todaySeoulISO())
const budget = useAmountInput(0)
const budgetSet = ref(false)
const error = ref<string | null>(null)
const pending = ref(false)
const { regions, regionsLoading, regionsError } = storeToRefs(tripStore)
let lastCreateBody = ''
let idempotencyKey = ''

const datesValid = () => !!startDate.value && !!endDate.value && endDate.value >= startDate.value
const steps = useStepRoute({
  base: 1,
  last: () => totalSteps.value,
  canEnter: (target) => (target < 2 || !!name.value.trim()) && (target < 3 || datesValid()),
  onBlocked: () => void validate(),
})
const { step, finishing } = steps
// 이전 단계의 오류 문구를 다음 화면에 남기지 않는다.
watch(step, () => (error.value = null))

const inputs = () => ({
  name: name.value,
  regionId: regionId.value,
  startDate: startDate.value,
  endDate: endDate.value,
  budget: budget.amount.value,
  budgetSet: budgetSet.value,
})
const untouched = JSON.stringify(inputs())
const isDirty = () => JSON.stringify(inputs()) !== untouched
/** 여행이 하나도 없으면 다른 화면으로 가도 라우터가 이 화면으로 돌려보내 내용이 그대로 남는다. */
const staysHere = (name: unknown) =>
  tripStore.initialized && tripStore.trips.length === 0 && !['account', 'notifications', 'chat', 'invitation'].includes(String(name))
const leaving = useLeaveConfirm((to) => isDirty() && !staysHere(to.name))

/* 세션이 만료되거나 새로고침해도 이어서 쓴다 */
const draft = useSessionDraft(() => ({ ...inputs(), originalRegionId, lastCreateBody, idempotencyKey }))
draft.keepOnReload(isDirty)
draft.restore((saved) => {
  name.value = saved.name
  // 수정에서 지역을 바꾸지 않았으면 지금 저장된 지역을 쓴다. 그 사이 서버에서 지역이 합쳐졌을 수 있다.
  if (!editing.value || saved.regionId !== saved.originalRegionId) regionId.value = saved.regionId
  startDate.value = saved.startDate
  endDate.value = saved.endDate
  budget.set(saved.budget)
  budgetSet.value = saved.budgetSet
  lastCreateBody = saved.lastCreateBody
  idempotencyKey = saved.idempotencyKey
})
steps.ensureEnterable()

watch(
  () => editingTrip.value.status === 'COMPLETED',
  (completed) => {
    if (!editing.value || !completed) return
    leaving.allow()
    void router.replace('/')
  },
)

/** 수정 후 새 기간 밖으로 나가는 기존 소비 수 (거부하지 않고 '기간 외'로 표시됨) */
const outsideExpenseCount = computed(() =>
  editing.value
    ? tripStore.current.expenses.filter(
        (expense) => expense.spentOn < startDate.value || expense.spentOn > endDate.value,
      ).length
    : 0,
)

const progress = computed(() => `${(step.value / totalSteps.value) * 100}%`)
const nightsText = computed(() => {
  const days = diffDays(startDate.value, endDate.value)
  if (Number.isNaN(days) || days < 0) return '오는 날을 가는 날 이후로 골라 주세요'
  return days === 0 ? '당일치기 여행이에요' : `${days}박 ${days + 1}일 여행이에요`
})

onMounted(async () => {
  try {
    await tripStore.loadRegions()
  } catch {
    error.value = '지역 목록을 불러오지 못했어요. 다시 시도해 주세요.'
  }
})

async function retryRegions() {
  error.value = null
  try {
    await tripStore.loadRegions(true)
  } catch {
    error.value = '지역 목록을 불러오지 못했어요. 다시 시도해 주세요.'
  }
}

const REGION_GONE_TEXT = '지역 목록이 바뀌었어요. 대표 지역을 다시 골라 주세요.'

/** 새 여행에 고른 지역이 정상으로 받은 지역 목록에 없으면 true. 수정은 서버가 거절할 때만 다시 고르게 한다. */
function regionGone() {
  if (editing.value || regionId.value === null) return false
  if (!regions.value.length || regionsLoading.value || regionsError.value) return false
  return !regions.value.some((region) => region.id === regionId.value)
}

function validate(): boolean {
  error.value = null
  if (step.value === 1 && !name.value.trim()) error.value = '여행 이름을 입력해 주세요.'
  if (step.value === 2 && !datesValid()) {
    error.value = '여행 기간을 다시 확인해 주세요.'
  }
  if (editing.value && step.value === 2 && !error.value) {
    const names = placesOutsidePeriod()
    if (names.length) {
      error.value = `${names.join(', ')}의 방문일이 새 기간 밖이에요. 방문일을 먼저 비우거나 옮겨 주세요.`
    }
  }
  if (!error.value && regionGone()) error.value = REGION_GONE_TEXT
  return error.value === null
}

/** 새 기간 밖 방문일을 가진 장소 이름 */
function placesOutsidePeriod() {
  return tripStore.current.places
    .filter((place) => place.visitedOn && (place.visitedOn < startDate.value || place.visitedOn > endDate.value))
    .map((place) => place.name)
}

const FIELD_ERROR_TEXT: Record<string, string> = {
  name: '여행 이름을 확인해 주세요.',
  regionId: '대표 지역을 다시 골라 주세요.',
  startDate: '가는 날을 확인해 주세요.',
  endDate: '오는 날을 확인해 주세요.',
  budget: '예산 금액을 확인해 주세요.',
}

/** Problem `code`로만 분기한다(`detail`은 표시하지 않음). */
function errorText(cause: unknown) {
  if (!(cause instanceof ApiError)) return '요청을 완료하지 못했어요. 다시 시도해 주세요.'
  switch (cause.code) {
    case 'NETWORK_ERROR':
      return '서버에 연결할 수 없습니다. 같은 내용으로 다시 시도해 주세요.'
    case 'VERSION_CONFLICT':
      return '여행 정보가 다른 곳에서 변경됐어요. 최신 정보를 확인한 뒤 다시 저장해 주세요.'
    case 'PRECONDITION_REQUIRED':
      return '저장 요청을 처리하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.'
    case 'TRIP_DATES_CONFLICT_WITH_VISITS': {
      const names = placesOutsidePeriod()
      return names.length
        ? `${names.join(', ')}의 방문일이 새 기간 밖이에요. 방문일을 먼저 비우거나 옮겨 주세요.`
        : '새 기간 밖에 방문일이 있는 장소가 있어요. 방문일을 먼저 비우거나 옮겨 주세요.'
    }
    case 'TRIP_PERMISSION_DENIED':
      return OWNER_ONLY_MESSAGE
    case 'TRIP_COMPLETED':
      return '완료한 여행은 수정할 수 없어요. 리포트에서 여행을 다시 시작해 주세요.'
    case 'BUDGET_UPDATE_NOT_SUPPORTED':
      return '예산은 예산 관리 화면에서 바꿔 주세요.'
    case 'INVALID_TRIP_NAME':
      return '여행 이름을 확인해 주세요.'
    case 'INVALID_TRIP_DATES':
      return '여행 기간을 다시 확인해 주세요.'
    case 'INVALID_REGION':
      return REGION_GONE_TEXT
    case 'INVALID_BUDGET':
      return '예산 금액을 확인해 주세요.'
    case 'IDEMPOTENCY_KEY_REUSED':
      return '입력 내용이 변경됐어요. 다시 저장해 주세요.'
    case 'IDEMPOTENCY_IN_PROGRESS':
      return '이전 요청을 처리하고 있어요. 잠시 뒤 다시 시도해 주세요.'
    case 'VALIDATION_ERROR': {
      const field = Object.keys(cause.fieldErrors()).find((key) => key in FIELD_ERROR_TEXT)
      if (field) return FIELD_ERROR_TEXT[field]
      break
    }
  }
  if (cause.status === 404) return '여행을 찾을 수 없어요. 여행 목록을 새로고침했어요.'
  return '여행 정보를 확인하고 다시 시도해 주세요.'
}

async function submit() {
  if (pending.value || finishing.value || !validate()) return
  pending.value = true
  error.value = null
  try {
    if (editing.value) {
      if (tripChanged.value) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
      if (openedInfo !== savedInfo()) throw new ApiError(412, 'VERSION_CONFLICT')
      await tripStore.updateTrip({
        name: name.value.trim(),
        regionId: regionId.value === originalRegionId ? undefined : regionId.value,
        startDate: startDate.value,
        endDate: endDate.value,
      })
      leaving.allow()
      await steps.finish('/')
      return
    }

    const input = {
      name: name.value.trim(),
      regionId: regionId.value,
      startDate: startDate.value,
      endDate: endDate.value,
      budget: budgetSet.value ? budget.amount.value : null,
    }
    const body = JSON.stringify(input)
    if (!idempotencyKey || body !== lastCreateBody) {
      idempotencyKey = crypto.randomUUID()
      lastCreateBody = body
    }
    await tripStore.createTrip(input, idempotencyKey)
    leaving.allow()
    await steps.finish({ path: '/done', query: { type: 'trip' } })
  } catch (cause) {
    if (cause instanceof ApiError && cause.code === 'INVALID_REGION') await tripStore.reloadRegions()
    openedInfo = savedInfo()
    error.value = errorText(cause)
  } finally {
    pending.value = false
  }
}

function next() {
  if (!validate()) return
  if (step.value < totalSteps.value) steps.goTo(step.value + 1)
  else void submit()
}

function back() {
  if (step.value > 1) steps.goTo(step.value - 1)
  else if (window.history.state?.back) router.back()
  else router.replace('/')
}

function toggleRegion(id: string) {
  regionId.value = regionId.value === id ? null : id
}

function onBudgetPress(key: KeypadKey) {
  if (key !== 'back' || budget.amount.value > 0) budgetSet.value = true
  budget.press(key)
}

function markBudgetUndecided() {
  budgetSet.value = false
  budget.set(0)
}
</script>

<template>
  <FullScreenLayout>
    <SubPageHeader :title="editing ? '여행 정보 수정' : undefined" @back="back">
      <div v-if="!editing || totalSteps > 1" class="progress"><div :style="{ width: progress }" /></div>
      <span v-if="!editing || totalSteps > 1" class="step-label">{{ step }}/{{ totalSteps }}</span>
    </SubPageHeader>

    <div v-if="step === 1" class="body">
      <!-- 여행이 하나도 없으면 알림함으로 가는 길이 없으므로 받은 초대를 여기서 보여 준다.
           새로고침하면 여행 목록을 읽기 전이므로 `initialized`는 보지 않는다. -->
      <ReceivedInvitations v-if="!tripStore.trips.length" />
      <h2>어떤 여행을<br />떠나나요?</h2>
      <label class="name-field">
        여행 이름
        <input v-model="name" maxlength="100" placeholder="예: 경주 1박 2일 여행" />
      </label>
      <div class="regions">
        <span>대표 지역 (선택)</span>
        <div v-if="regions.length" class="chips">
          <ChipButton
            v-for="r in regions"
            :key="r.id"
            size="lg"
            tone="brand"
            class="region-chip"
            :selected="regionId === r.id"
            :disabled="regionsLoading || pending"
            @click="toggleRegion(r.id)"
          >
            {{ r.name }}
          </ChipButton>
        </div>
        <p v-else-if="regionsLoading" class="region-message">지역 목록을 불러오는 중이에요.</p>
        <p v-else class="region-message" role="alert">
          지역 선택을 사용할 수 없어요.
          <button type="button" :disabled="regionsLoading" @click="retryRegions">다시 시도</button>
        </p>
        <p v-if="regionsError && regions.length" class="region-message" role="alert">
          지역 목록을 새로고침하지 못했어요.
          <button type="button" :disabled="regionsLoading" @click="retryRegions">다시 시도</button>
        </p>
      </div>
      <!-- 여행이 하나도 없으면 홈에 갈 수 없으므로 여기서도 들어갈 수 있게 한다 -->
      <ChatEntryCard v-if="tripStore.initialized && !tripStore.trips.length" class="chat-entry" />
    </div>

    <div v-else-if="step === 2" class="body">
      <h2>언제 떠나나요?</h2>
      <div class="dates">
        <label>가는 날<input v-model="startDate" type="date" /></label>
        <label>오는 날<input v-model="endDate" type="date" :min="startDate" /></label>
      </div>
      <div class="nights">{{ nightsText }}</div>
      <p v-if="outsideExpenseCount > 0" class="hint">
        새 기간 밖의 소비 {{ outsideExpenseCount }}건은 지우지 않고 리포트에서 '기간 외'로 보여드려요.
      </p>
    </div>

    <AmountEntryLayout v-else class="budget-entry" :disabled="pending" @press="onBudgetPress">
      <h2>전체 예산은<br />얼마로 할까요?</h2>
      <div class="amount" :class="{ empty: !budgetSet }">{{ budgetSet ? budget.text.value : '미정' }}</div>
      <p class="hint">예산 없이도 소비를 기록할 수 있어요.</p>
      <button type="button" class="undecided" :class="{ selected: !budgetSet }" @click="markBudgetUndecided">
        예산 미정
      </button>
      <template #footer>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <button type="button" class="primary" :disabled="pending || regionsLoading" @click="next">여행 만들기</button>
        <button v-if="budgetSet" type="button" class="skip" :disabled="pending" @click="markBudgetUndecided">
          나중에 정할게요
        </button>
      </template>
    </AmountEntryLayout>

    <div v-if="step < 3" class="bottom">
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <button type="button" class="primary" :disabled="pending || regionsLoading" @click="next">
        {{ step === totalSteps ? '수정 저장' : '다음' }}
      </button>
    </div>
    <LeaveConfirmSheet v-if="leaving.asking.value" @leave="leaving.confirmLeave" @stay="leaving.stay" />
  </FullScreenLayout>
</template>

<style scoped>
.progress {
  flex: 1;
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--color-track);
  overflow: hidden;
  margin: 0 16px 0 4px;
}
.progress div {
  height: 100%;
  background: var(--color-brand);
  transition: width 0.25s;
}
.step-label {
  font-size: 13px;
  color: var(--color-text-faint);
  padding-right: 12px;
}

.body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}
.budget-entry {
  --entry-top: 16px;
}
h2 {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.8px;
  line-height: 1.4;
}
.name-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--color-brand);
  font-weight: 600;
}
.name-field input {
  height: 52px;
  border: 0;
  border-bottom: 2px solid var(--color-brand);
  padding: 0;
  background: none;
  font-size: 20px;
  font-weight: 600;
  outline: none;
  color: var(--color-text);
}
.chat-entry {
  background: var(--color-bg);
}
.regions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.regions > span {
  font-size: 13px;
  color: var(--color-text-muted);
  font-weight: 600;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.region-chip:not(.selected) {
  background: var(--color-bg);
}

.dates {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
  margin-top: -4px;
}
.dates label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--color-text-muted);
  font-weight: 600;
}
.dates input {
  height: 52px;
  border: 0;
  border-radius: 14px;
  padding: 0 10px;
  background: var(--color-bg);
  font-size: 15px;
  width: 100%;
}
.nights {
  background: var(--color-brand-soft);
  border-radius: 16px;
  padding: 14px 16px;
  font-size: 15px;
  font-weight: 700;
  color: var(--color-brand);
  margin-top: -4px;
}

.amount {
  font-size: min(36px, 12vw);
  font-weight: 800;
  letter-spacing: -1.3px;
  margin-top: 20px;
}
.amount.empty {
  color: #c3cbc7;
}
.hint {
  font-size: 14px;
  color: var(--color-text-faint);
  margin-top: 6px;
}
.undecided {
  align-self: flex-start;
  min-height: 40px;
  margin-top: 16px;
  padding: 0 14px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-pill);
  color: var(--color-text-muted);
  font-size: 13px;
  font-weight: 600;
}
.undecided.selected {
  border-color: var(--color-brand);
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.region-message {
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
}
.region-message button {
  margin-left: 6px;
  color: var(--color-brand);
  font-weight: 700;
}
.bottom {
  flex: none;
  padding: 8px 16px calc(12px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.error {
  font-size: 13px;
  color: var(--color-danger);
  padding: 0 4px 6px;
}
.primary {
  width: 100%;
  height: 56px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 17px;
  font-weight: 700;
}
.skip {
  min-height: 44px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-muted);
}
</style>
