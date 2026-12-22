<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AmountEditSheet from '@/domains/budget/components/AmountEditSheet.vue'
import AdditionSheet from '@/domains/transport/components/AdditionSheet.vue'
import ChoiceChips from '@/domains/transport/components/ChoiceChips.vue'
import FareLeg from '@/domains/transport/components/FareLeg.vue'
import NodeSearchSheet from '@/domains/transport/components/NodeSearchSheet.vue'
import { getPriceSources } from '@/domains/transport/api'
import { useFareLookup } from '@/domains/transport/composables/useFareLookup'
import { MAX_PEOPLE, useTransportPlan } from '@/domains/transport/composables/useTransportPlan'
import { additionErrorText } from '@/domains/transport/errors'
import { budgetFit, toAdditionItems, totalOf } from '@/domains/transport/fares'
import { FARE_SOURCE_TEXT, LEG_NAMES, MODE_NAMES, TRANSPORT_MODES, budgetFitText } from '@/domains/transport/labels'
import { useTransportAdditionStore } from '@/domains/transport/stores/transportAdditionStore'
import { useSessionDraft } from '@/domains/auth/composables/useSessionDraft'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { ApiError } from '@/shared/api/client'
import { useToast } from '@/shared/composables/useToast'
import { formatMonthDayWithWeekday } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'

/**
 * @typedef {import('@/domains/transport/labels').Leg} Leg
 * @typedef {import('@/domains/transport/labels').TransportMode} TransportMode
 * @typedef {import('@/domains/transport/fares').FareRow} FareRow
 */

const props = defineProps({
  trip: { type: /** @type {import('vue').PropType<import('@/domains/trip/types').Trip>} */ (Object), required: true },
})

const TRIP_KINDS = [
  { value: 'round', label: '왕복' },
  { value: 'one-way', label: '편도' },
]
const MODE_OPTIONS = TRANSPORT_MODES.map((mode) => ({ value: mode, label: MODE_NAMES[mode] }))

const router = useRouter()
const toast = useToast()
const tripStore = useTripStore()
const { current } = storeToRefs(tripStore)
const addition = useTransportAdditionStore()
const completed = computed(() => isTripCompleted(props.trip))

/* ---------- 조회할 수 있는 수단 ---------- */

const sources = ref(/** @type {import('@/domains/transport/api').PriceSource[]} */ ([]))
const sourceState = ref(/** @type {'loading' | 'ready' | 'off' | 'error'} */ ('loading'))
const closing = new AbortController()
onBeforeUnmount(() => closing.abort())

async function loadSources() {
  sourceState.value = 'loading'
  try {
    sources.value = await getPriceSources(closing.signal)
    sourceState.value = sources.value.some((source) => source.status === 'AVAILABLE') ? 'ready' : 'off'
  } catch (error) {
    // 이 기능이 없는 서버는 404로 답한다. 꺼진 것과 같게 본다.
    sourceState.value = error instanceof ApiError && error.status === 404 ? 'off' : 'error'
  }
}
onMounted(loadSources)

const modes = computed(() =>
  sources.value.filter((source) => source.status === 'AVAILABLE' && source.mode !== 'FLIGHT').map((source) => source.mode),
)

/* ---------- 조건과 조회 ---------- */

const plan = useTransportPlan(props.trip, modes)
const { roundTrip, dates, people, routes, picks, legs, dateError, requests, chosen } = plan
const lookup = useFareLookup()
const section = ref(/** @type {HTMLElement | null} */ (null))

const draft = useSessionDraft(() => (plan.isDirty() ? { tripId: props.trip.id, plan: plan.snapshot() } : null))
draft.restore((saved) => {
  if (saved.tripId === props.trip.id) plan.restore(saved.plan)
})

watch(requests, (current) => lookup.keepOnly(current))
/** 아직 조회하지 않은 조건 */
const waitingRequests = computed(() =>
  requests.value.filter((request) => lookup.slots.value[request.slot]?.request.key !== request.key),
)

/** @param {Leg} leg */
const slotsOf = (leg) =>
  requests.value.flatMap((request) => {
    const slot = lookup.slots.value[request.slot]
    return request.leg === leg && slot ? [slot] : []
  })

async function lookUp() {
  lookup.lookUp(waitingRequests.value)
  await nextTick()
  const title = section.value?.querySelector('#leg-outbound')
  if (!(title instanceof HTMLElement)) return
  title.focus({ preventScroll: true })
  title.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
}

/** @param {number} delta */
function changePeople(delta) {
  people.value = Math.min(MAX_PEOPLE, Math.max(1, people.value + delta))
}

/* ---------- 출발지와 도착지 ---------- */

const ENDS = /** @type {{ key: 'origin' | 'destination', label: string }[]} */ ([
  { key: 'origin', label: '출발' },
  { key: 'destination', label: '도착' },
])
const searching = ref(/** @type {{ mode: TransportMode, end: 'origin' | 'destination' } | null} */ (null))
/** 수단을 바꿔도 같은 지역을 다시 치지 않게 마지막 검색어를 넣어 준다. */
const lastKeywords = ref({ origin: '', destination: '' })

/** @param {{ node: import('@/domains/transport/api').TransportNode, keyword: string }} found */
function chooseNode({ node, keyword }) {
  if (!searching.value) return
  const { mode, end } = searching.value
  plan.setNode(mode, end, node)
  lastKeywords.value[end] = keyword
  searching.value = null
}

/** @param {TransportMode} mode */
const samePlace = (mode) => {
  const { origin, destination } = routes.value[mode] ?? {}
  return !!origin && origin.id === destination?.id
}

/* ---------- 금액 고르기 ---------- */

/** @param {FareRow} row @param {Leg} leg */
const requestKeyOf = (leg, row) => lookup.slots.value[`${leg}:${row.mode}`]?.request.key ?? null

/** @param {Leg} leg @param {FareRow} row */
function selectFare(leg, row) {
  if (row.adultFare === null) return
  picks.value[leg] = { mode: row.mode, adultAmount: row.adultFare, row, requestKey: requestKeyOf(leg, row) }
}

/**
 * 직접 넣는 금액. `row`가 있으면 그 줄의 금액을 채우거나 고치는 것이라 수단을 바꾸지 않는다.
 * @typedef {{ leg: Leg, mode: TransportMode, row: FareRow | null, requestKey: string | null, initial: number }} ManualEntry
 */
const manual = ref(/** @type {ManualEntry | null} */ (null))

/** @param {Leg} leg @param {{ mode?: TransportMode, row?: FareRow }} from */
function openManual(leg, { mode, row }) {
  manual.value = {
    leg,
    mode: mode ?? modes.value[0] ?? TRANSPORT_MODES[0],
    row: row ?? null,
    requestKey: row ? requestKeyOf(leg, row) : null,
    initial: 0,
  }
}

/** @param {Leg} leg */
function editPick(leg) {
  const pick = picks.value[leg]
  if (pick) manual.value = { leg, mode: pick.mode, row: pick.row, requestKey: pick.requestKey, initial: pick.adultAmount }
}

/** @param {number} amount */
function saveManual(amount) {
  if (!manual.value) return
  const { leg, mode, row, requestKey } = manual.value
  picks.value[leg] = { mode, adultAmount: amount, row, requestKey }
  manual.value = null
}

function manualFromSearch() {
  const mode = searching.value?.mode
  searching.value = null
  openManual('outbound', { mode })
}

/* ---------- 예산에 더하기 ---------- */

addition.restore()

const items = computed(() =>
  toAdditionItems(
    chosen.value.map((item) => item.pick),
    people.value,
  ),
)
const total = computed(() => totalOf(items.value))
const fitText = computed(() => budgetFitText(budgetFit(current.value.budget, total.value)))

const confirming = ref(false)
const confirmError = ref('')
const budgetState = ref(/** @type {'loading' | 'ready' | 'error'} */ ('loading'))

async function reloadBudget() {
  budgetState.value = 'loading'
  try {
    await tripStore.refreshBudget()
    budgetState.value = 'ready'
  } catch {
    budgetState.value = 'error'
  }
}
onMounted(() => tripStore.refreshBudget().catch(() => undefined))

function openConfirm() {
  confirmError.value = ''
  confirming.value = true
  void reloadBudget()
}

async function confirmAddition() {
  const budget = current.value.budget
  if (!budget || budgetState.value !== 'ready' || addition.sending) return
  const sent = { tripId: props.trip.id, version: budget.version, items: items.value }
  handleOutcome(await addition.add(sent), sent)
}

async function resendAddition() {
  if (!addition.pending || addition.sending) return
  const sent = { ...addition.pending }
  handleOutcome(await addition.resend(), sent)
}

/**
 * @param {import('@/domains/transport/stores/transportAdditionStore').AdditionOutcome} outcome
 * @param {{ tripId: string, version: number, items: { amount: number }[] }} sent
 */
function handleOutcome(outcome, sent) {
  if (outcome.result === 'added') {
    confirming.value = false
    // 같은 금액을 모르고 한 번 더 더하지 않게, 더한 것은 고른 목록에서 뺀다.
    if (JSON.stringify(sent.items) === JSON.stringify(items.value)) picks.value = {}
    toast.show(`교통비에 ${formatWon(totalOf(sent.items))}을 더했어요.`, 3200)
    return
  }
  if (outcome.result === 'unconfirmed') {
    confirming.value = false
    return
  }
  rejectAddition(outcome.error, sent)
}

/** 더해지지 않은 것이 확실할 때. 자동으로 다시 더하지 않는다. @param {unknown} error @param {{ tripId: string, version: number }} sent */
function rejectAddition(error, sent) {
  if (tripStore.trip.id !== sent.tripId) {
    toast.show('여행을 찾을 수 없어요. 여행 목록을 새로 불러왔어요.', 3200)
    void router.replace('/')
    return
  }
  // 여행을 완료하면 버전도 바뀌어 서버가 412로 먼저 답한다. 다시 읽은 상태로 안내한다.
  const text = additionErrorText(completed.value ? new ApiError(409, 'TRIP_COMPLETED') : error)
  if (error instanceof ApiError && error.status === 412 && chosen.value.length && !completed.value) {
    // 스토어가 여행을 다시 읽었다. 못 읽었으면 옛 금액으로 다시 확인받지 않는다.
    const budget = current.value.budget
    budgetState.value = budget && budget.version !== sent.version ? 'ready' : 'error'
    confirmError.value = text
    confirming.value = true
    return
  }
  if (completed.value || !confirming.value) {
    confirming.value = false
    toast.show(text, 3200)
    return
  }
  confirmError.value = text
}

async function giveUpPending() {
  addition.forget()
  try {
    await tripStore.refreshBudget()
    toast.show('다시 보내지 않아요. 예산 관리에서 교통비를 확인해 주세요.', 3200)
  } catch {
    toast.show('최신 예산을 불러오지 못했어요. 예산 관리에서 교통비를 확인해 주세요.', 3200)
  }
}

/** 다른 여행에 더하다 만 것이면 그 여행의 이름을 함께 보여 준다. */
const pendingTripName = computed(() => {
  const tripId = addition.pending?.tripId
  if (!tripId || tripId === props.trip.id) return ''
  return tripStore.trips.find((item) => item.id === tripId)?.name ?? '다른 여행'
})
</script>

<template>
  <div ref="section" class="content no-scrollbar">
    <p v-if="completed" class="notice">완료한 여행이라 보기만 할 수 있어요. 예산에 더하려면 여행을 다시 시작해 주세요.</p>

    <section class="card conditions" aria-label="비교할 조건">
      <p class="trip">
        <b>{{ trip.name }}</b>
        <span>{{ formatMonthDayWithWeekday(trip.startDate) }} – {{ formatMonthDayWithWeekday(trip.endDate) }}</span>
      </p>
      <ChoiceChips
        label="편도 또는 왕복"
        name="trip-kind"
        :model-value="roundTrip ? 'round' : 'one-way'"
        :options="TRIP_KINDS"
        @update:model-value="roundTrip = $event === 'round'"
      />
      <div class="dates">
        <label>
          가는 날
          <input v-model="dates.outbound" type="date" :min="plan.today" :max="plan.lastDate" />
        </label>
        <label v-if="roundTrip">
          오는 날
          <input v-model="dates.inbound" type="date" :min="dates.outbound || plan.today" :max="plan.lastDate" />
        </label>
      </div>
      <p v-if="dateError" class="problem" role="alert">{{ dateError }}</p>
      <p v-else-if="trip.endDate < plan.today" class="hint">여행 기간이 지나 오늘부터 비교해요. 여행 날짜는 바뀌지 않아요.</p>
      <p v-else-if="legs.some(plan.outsideTrip)" class="hint">여행 기간 밖의 날짜가 있어요. 여행 날짜는 바뀌지 않아요.</p>
      <div class="people" role="group" aria-label="인원">
        <span>인원</span>
        <button type="button" aria-label="인원 줄이기" :disabled="people <= 1" @click="changePeople(-1)">−</button>
        <output aria-live="polite">{{ people }}명</output>
        <button type="button" aria-label="인원 늘리기" :disabled="people >= MAX_PEOPLE" @click="changePeople(1)">+</button>
      </div>
      <p class="hint">모두 어른 운임으로 계산해요. 할인과 남은 좌석은 반영되지 않아요.</p>
    </section>

    <p v-if="sourceState === 'loading'" class="notice" role="status">조회할 수 있는 교통수단을 확인하고 있어요…</p>
    <div v-else-if="sourceState === 'error'" class="notice" role="alert">
      <span>운임을 조회할 수 있는지 확인하지 못했어요. 금액은 직접 넣을 수 있어요.</span>
      <button type="button" @click="loadSources">다시 시도</button>
    </div>
    <p v-else-if="sourceState === 'off'" class="notice">
      지금은 운임을 조회할 수 없어요. 예매처에서 확인한 금액을 직접 넣어 주세요.
    </p>
    <section v-else class="card routes" aria-labelledby="routes-title">
      <h2 id="routes-title">어디에서 어디로 가나요?</h2>
      <p class="hint">비교할 교통수단만 고르세요. 오는 편은 반대 방향으로 조회해요.</p>
      <div v-for="mode in modes" :key="mode" class="route" role="group" :aria-label="MODE_NAMES[mode]">
        <b>{{ MODE_NAMES[mode] }}</b>
        <div class="ends">
          <button
            v-for="end in ENDS"
            :key="end.key"
            type="button"
            :class="{ filled: routes[mode]?.[end.key] }"
            @click="searching = { mode, end: end.key }"
          >
            <small>{{ end.label }}</small>
            {{ routes[mode]?.[end.key]?.name ?? '고르기' }}
          </button>
        </div>
        <p v-if="samePlace(mode)" class="problem" role="alert">출발지와 도착지가 같아요. 하나를 바꿔 주세요.</p>
      </div>
      <button v-if="waitingRequests.length || !requests.length" type="button" class="look-up" :disabled="!waitingRequests.length" @click="lookUp">
        기준 운임 조회
      </button>
    </section>

    <FareLeg
      v-for="leg in legs"
      :key="leg"
      :leg="leg"
      :date="dates[leg]"
      :people="people"
      :slots="slotsOf(leg)"
      :pick="picks[leg] ?? null"
      @select="selectFare(leg, $event)"
      @manual="openManual(leg, $event)"
      @edit="editPick(leg)"
      @remove="delete picks[leg]"
      @retry="lookup.retry($event)"
    />

    <section v-if="sources.length" class="card booking" aria-labelledby="booking-title">
      <h2 id="booking-title">공식 예매처</h2>
      <p class="hint">실제 요금과 좌석은 예매처에서 확인해 주세요. 새 창으로 열려요.</p>
      <div v-for="source in sources" :key="source.mode" class="booking-mode">
        <b>{{ MODE_NAMES[source.mode] }}</b>
        <p v-if="source.mode === 'FLIGHT'" class="hint">
          국내선은 운임을 비교하지 않아요. 공식 예매처에서 확인한 금액을 직접 넣어 주세요.
        </p>
        <div class="links">
          <a v-for="link in source.bookingLinks" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer">
            {{ link.name }}<span class="sr-only">(새 창)</span>
          </a>
        </div>
        <div v-if="source.mode === 'FLIGHT'" class="links">
          <button v-for="leg in legs" :key="leg" type="button" @click="openManual(leg, { mode: 'FLIGHT' })">
            {{ LEG_NAMES[leg] }} 국내선 금액 입력
          </button>
        </div>
      </div>
    </section>

    <p v-if="sourceState === 'ready'" class="footnote">{{ FARE_SOURCE_TEXT }}</p>
  </div>

  <div v-if="addition.sending && !confirming" class="bar" role="status">교통비를 더하고 있어요…</div>
  <div v-else-if="addition.pending && !addition.sending" class="bar" role="alert">
    <p>
      <template v-if="pendingTripName">'{{ pendingTripName }}' 여행의 </template>교통비
      {{ formatWon(totalOf(addition.pending.items)) }}을 더한 결과를 확인하지 못했어요.
    </p>
    <small>다시 보내도 두 번 더해지지 않아요. 아직 더해지지 않았으면 이번에 더해요.</small>
    <div class="bar-actions">
      <button type="button" class="primary" @click="resendAddition">다시 확인</button>
      <button type="button" class="secondary" @click="giveUpPending">그만두기</button>
    </div>
  </div>
  <div v-else-if="chosen.length" class="bar">
    <p class="total">
      <span>{{ chosen.map((item) => LEG_NAMES[item.leg]).join(' + ') }} · {{ people }}명</span>
      <b>{{ formatWon(total) }}</b>
    </p>
    <small v-if="fitText" class="fit">{{ fitText }}</small>
    <button v-if="!completed" type="button" class="primary" @click="openConfirm">예산에 더하기</button>
  </div>

  <NodeSearchSheet
    v-if="searching"
    :mode="searching.mode"
    :end="searching.end"
    :initial-keyword="lastKeywords[searching.end]"
    @close="searching = null"
    @select="chooseNode"
    @manual="manualFromSearch"
  />
  <AmountEditSheet
    v-if="manual"
    :title="`${LEG_NAMES[manual.leg]} 1명 금액`"
    :subtitle="
      manual.row ? `${MODE_NAMES[manual.mode]} ${manual.row.gradeName} · ${manual.row.route}` : '예매처에서 확인한 금액을 넣어 주세요.'
    "
    :initial="manual.initial"
    :minimum="1"
    save-label="이 금액으로 하기"
    @close="manual = null"
    @save="saveManual"
  >
    <ChoiceChips v-if="!manual.row" class="manual-modes" v-model="manual.mode" label="교통수단" name="manual-mode" :options="MODE_OPTIONS" />
  </AmountEditSheet>
  <AdditionSheet
    v-if="confirming"
    :legs="chosen"
    :people="people"
    :budget="current.budget"
    :budget-state="budgetState"
    :sending="addition.sending"
    :error="confirmError"
    @close="confirming = false"
    @confirm="confirmAddition"
    @reload="reloadBudget"
  />
</template>

<style scoped>
.manual-modes {
  margin-bottom: 10px;
}
/* 숨은 글자(.sr-only)가 이 안에서 잘리게 기준을 둔다. 없으면 바깥 화면까지 스크롤된다 */
.content {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px calc(24px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.content > * {
  flex: none;
}
.notice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-radius: 16px;
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 13px;
  line-height: 1.6;
}
.notice button {
  flex: none;
  min-height: 44px;
  font-weight: 700;
  color: var(--color-brand);
}
.card {
  padding: 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
h2 {
  font-size: 17px;
  font-weight: 800;
}
.trip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  color: var(--color-text-muted);
}
.trip b {
  font-size: 16px;
  color: var(--color-text);
}
.dates {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  gap: 8px;
}
.dates label {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.dates input {
  width: 100%;
  height: 48px;
  padding: 0 10px;
  border: 1px solid var(--color-line);
  border-radius: 14px;
  background: var(--color-surface);
  font-size: 15px;
  color: var(--color-text);
}
.people {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
}
.people span {
  margin-right: auto;
}
.people output {
  min-width: 48px;
  text-align: center;
}
.people button {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--color-bg);
  font-size: 20px;
}
.people button:disabled {
  opacity: 0.4;
}
.hint {
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.problem {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-danger);
}
.route {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}
.ends {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.ends button {
  min-height: 52px;
  padding: 6px 12px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  border-radius: 14px;
  background: var(--color-bg);
  text-align: left;
  line-height: 1.4;
  color: var(--color-text-muted);
}
.ends button.filled {
  font-weight: 700;
  color: var(--color-text);
}
.ends small {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.look-up,
.bar .primary {
  min-height: 52px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}
.look-up:disabled {
  opacity: 0.5;
}
.booking-mode {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.links a,
.links button {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--color-bg);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  color: var(--color-text-sub);
}
.links button {
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.footnote {
  padding: 0 4px;
  font-size: 12px;
  color: var(--color-text-muted);
}
.bar {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px calc(12px + var(--safe-bottom));
  background: var(--color-surface);
  box-shadow: 0 -6px 20px rgba(0, 0, 0, 0.06);
  font-size: 14px;
  line-height: 1.5;
}
.bar small {
  font-size: 12px;
  color: var(--color-text-muted);
}
.bar .fit {
  color: var(--color-notice-text);
}
.total {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 8px;
}
.total b {
  font-size: 20px;
  letter-spacing: -0.5px;
}
.bar-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.bar .secondary {
  border-radius: 16px;
  background: var(--color-bg);
  font-size: 15px;
  font-weight: 700;
}
</style>
