<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import TargetOptionItem from '@/pages/record/components/TargetOptionItem.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import type { RecordTarget, TargetOption } from '@/pages/record/composables/useRecordForm'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripShared } from '@/domains/trip/types'
import { usePinnedTrip } from '@/domains/trip/composables/usePinnedTrip'
import { actorName } from '@/domains/sharing/people'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { CATEGORY_ORDER, COMMON_COSTS, COMMON_COST_ORDER, EXPENSE_CATEGORIES } from '@/domains/expense/constants'
import { useExpenseCategory } from '@/domains/expense/composables/useExpenseCategory'
import {
  cancelReceipt,
  confirmReceipt,
  getReceipt,
  getReceiptImage,
  isReceiptPending,
  listAllReceipts,
  pollReceipt,
  retryReceipt,
  uploadReceipt,
  type ReceiptConfirmInput,
  type ReceiptDto,
  UNSETTLED_RECEIPT_STATUSES,
} from '@/domains/receipt/api'
import { ApiError } from '@/shared/api/client'
import { createIdempotencyKeyHolder, isUncertainResult, newIdempotencyKey } from '@/shared/api/idempotency'
import { ocrFailureGuide } from '@/domains/receipt/ocrFailure'
import { useSessionDraft } from '@/domains/auth/composables/useSessionDraft'
import { useFieldError } from '@/shared/composables/useFieldError'
import { useToast } from '@/shared/composables/useToast'
import { formatMonthDay, seoulISODate, todaySeoulISO } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'

/** 신뢰도가 이 값보다 낮은 OCR 필드는 "확인 필요"로 표시한다. */
const LOW_CONFIDENCE = 0.8

const route = useRoute()
const router = useRouter()
const tripStore = useTripStore()
const { trip } = storeToRefs(tripStore)
const { places } = useSavedPlaces()
const toast = useToast()
const today = todaySeoulISO()

type Phase = 'pick' | 'uploading' | 'processing' | 'failed' | 'review' | 'closed' | 'loadError'
const phase = ref<Phase>('pick')
const receipt = ref<ReceiptDto | null>(null)
/** 확인 화면에서 저장 오류가 가리키는 입력 항목 */
type ReviewField = 'amount' | 'date' | 'merchantName' | 'target' | 'category' | 'memo'
const { message: error, field: errorField, set: setError, clear: clearError, resolve, reveal } = useFieldError<ReviewField>()
const reviewRef = ref<HTMLElement | null>(null)
const busy = ref(false)
const imageUrl = ref<string | null>(null)
const imageExpired = ref(false)
let pollAbort: AbortController | null = null

const uploadKeys = createIdempotencyKeyHolder()
const confirmKeys = createIdempotencyKeyHolder()

/* 검토 입력값 */
const amountText = ref('')
/** 영수증에서 읽지 못했으면 비워 두고, 사용자가 고른 뒤에만 저장한다. */
const spentOn = ref('')
const merchantName = ref('')
const memo = ref('')
const categoryChoice = useExpenseCategory('food')
const { category } = categoryChoice
const target = ref<RecordTarget | null>(null)

// 문제 항목을 고치면 안내를 바로 지운다. 저장 실패 처리에서 장소를 비우는 것은 고친 것이 아니다.
watch(amountText, () => resolve('amount'), { flush: 'sync' })
watch(spentOn, () => resolve('date'), { flush: 'sync' })
watch(merchantName, () => resolve('merchantName'), { flush: 'sync' })
watch(memo, () => resolve('memo'), { flush: 'sync' })
watch(category, () => resolve('category'), { flush: 'sync' })
watch(target, (next) => next && resolve('target'), { flush: 'sync' })

/* 세션이 만료돼도 다시 로그인하면 확인하던 값을 이어서 쓴다. 영수증 이미지는 남기지 않고 서버에서 다시 받는다. */
const draft = useSessionDraft(() =>
  phase.value === 'review'
    ? {
        amountText: amountText.value,
        spentOn: spentOn.value,
        merchantName: merchantName.value,
        memo: memo.value,
        category: category.value,
        chosenCategory: categoryChoice.chosen.value,
        target: target.value,
        idempotency: confirmKeys.snapshot(),
      }
    : null,
)

/** 보관한 확인 값을 되돌린다. 그 사이 여행에서 빠진 장소는 고르지 않은 상태로 둔다. */
function restoreReview() {
  draft.restore((saved) => {
    amountText.value = saved.amountText
    spentOn.value = saved.spentOn
    merchantName.value = saved.merchantName
    memo.value = saved.memo
    const placeId = saved.target?.kind === 'place' ? saved.target.id : null
    target.value = placeId && !places.value.some((place) => place.id === placeId) ? null : saved.target
    confirmKeys.restore(saved.idempotency)
    // 결과를 모르는 요청이 남아 있으면 같은 본문으로 다시 보내야 하므로 유형을 다시 찾지 않는다.
    const lookUpId = placeId && !saved.idempotency.key ? attractionIdOf(placeId) : null
    categoryChoice.restore(saved.category, saved.chosenCategory, lookUpId)
  })
}

/** 이 화면을 연 여행. 그 여행이 사라져 앱의 여행이 바뀌어도 다른 여행에 올리거나 확정하지 않는다. */
const { tripId } = usePinnedTrip()
const auth = useAuthStore()

/** 취소는 올린 사람과 만든 사람만 한다. 이 값을 주지 않는 서버에서는 지금처럼 할 수 있다. */
const canCancel = computed(() => receipt.value?.canDelete !== false)

/** 다른 사람이 올린 영수증이면 누가 올렸는지 */
function uploaderText(item: ReceiptDto) {
  const name = item.uploadedBy?.userId === auth.user?.id ? null : actorName(item.uploadedBy)
  return name ? `${name} 님이 올림` : '올림'
}

function leave() {
  pollAbort?.abort()
  if (window.history.state?.back) router.back()
  else router.replace('/')
}

function setReceiptQuery(id: string) {
  void router.replace({ query: { ...route.query, id } })
}

/* ---------- 이어서 확인할 영수증 (서버 목록) ---------- */

const unsettled = ref<ReceiptDto[]>([])
const unsettledLoading = ref(false)
const unsettledError = ref(false)

/** 확정·취소·만료 전 영수증을 `GET /trips/{tripId}/receipts`로 끝 페이지까지 받는다. */
async function loadUnsettled() {
  const id = tripId.value
  if (!id || trip.value.status === 'COMPLETED') return
  unsettledLoading.value = true
  unsettledError.value = false
  try {
    const items = await listAllReceipts(id, { status: UNSETTLED_RECEIPT_STATUSES })
    if (id === tripId.value) unsettled.value = items
  } catch {
    if (id === tripId.value) unsettledError.value = true
  } finally {
    unsettledLoading.value = false
  }
}

const UNSETTLED_LABELS: Partial<Record<ReceiptDto['status'], string>> = {
  UPLOADED: '읽는 중',
  PROCESSING: '읽는 중',
  REVIEW_REQUIRED: '확인 필요',
  FAILED: '읽기 실패',
}

function unsettledTitle(item: ReceiptDto) {
  const amount = item.totalAmount !== null && item.currency === 'KRW' ? ` · ${formatWon(item.totalAmount)}` : ''
  return `${item.merchantName ?? '영수증'}${amount}`
}

function openUnsettled(item: ReceiptDto) {
  if (busy.value) return
  error.value = null
  setReceiptQuery(item.id)
  applyReceipt(item)
}

/* ---------- 업로드 ---------- */

const UPLOAD_MESSAGES: Record<string, string> = {
  FILE_TOO_LARGE: '10MB 이하 이미지로 다시 골라 주세요.',
  IMAGE_DIMENSIONS_TOO_LARGE: '사진 해상도가 너무 커요. 4,000만 화소 이하로 줄이거나 다른 사진을 골라 주세요.',
  UNSUPPORTED_MEDIA_TYPE: 'JPG·PNG·WebP 이미지만 올릴 수 있어요. HEIC 사진은 JPG로 바꾼 뒤 올려 주세요.',
  INVALID_IMAGE: '이미지를 읽을 수 없어요. 다른 사진으로 다시 시도해 주세요.',
  TRIP_COMPLETED: '완료한 여행에는 영수증을 올릴 수 없어요.',
  IDEMPOTENCY_KEY_REUSED: '같은 요청이 다른 파일로 처리된 적이 있어요. 사진을 다시 골라 주세요.',
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  error.value = null
  busy.value = true
  phase.value = 'uploading'
  // 같은 파일 재전송에만 같은 키를 쓴다.
  const key = uploadKeys.keyFor({ name: file.name, size: file.size, lastModified: file.lastModified, type: file.type })
  try {
    const result = await uploadReceipt(tripId.value, file, key)
    uploadKeys.reset()
    setReceiptQuery(result.receipt.id)
    await waitForOcr(result.receipt.id, result.retryAfterSeconds ?? result.receipt.pollAfterSeconds)
  } catch (failure) {
    if (!isUncertainResult(failure)) uploadKeys.reset()
    phase.value = 'pick'
    const code = failure instanceof ApiError ? failure.code : null
    await tripStore.checkTripAfterNotFound(failure)
    error.value =
      (code && UPLOAD_MESSAGES[code]) ||
      (isUncertainResult(failure)
        ? '연결이 불안정해 업로드 결과를 확인하지 못했어요. 같은 사진을 다시 고르면 안전하게 다시 보내요.'
        : '영수증을 올리지 못했어요. 다시 시도하거나 직접 기록해 주세요.')
  } finally {
    busy.value = false
  }
}

/* ---------- OCR 대기 ---------- */

async function waitForOcr(receiptId: string, delaySeconds: number) {
  phase.value = 'processing'
  pollAbort?.abort()
  pollAbort = new AbortController()
  try {
    const result = await pollReceipt(tripId.value, receiptId, {
      initialDelaySeconds: delaySeconds,
      signal: pollAbort.signal,
    })
    applyReceipt(result)
  } catch (failure) {
    if (failure instanceof ApiError && failure.code === 'POLLING_ABORTED') return
    phase.value = 'failed'
    error.value =
      failure instanceof ApiError && failure.code === 'RECEIPT_POLLING_TIMEOUT'
        ? '영수증을 읽는 데 시간이 오래 걸려요. 잠시 후 다시 확인해 주세요.'
        : '영수증 상태를 확인하지 못했어요.'
  }
}

/** 영수증 상태에 맞춰 화면 단계를 정한다. */
function applyReceipt(next: ReceiptDto) {
  receipt.value = next
  if (isReceiptPending(next.status)) {
    void waitForOcr(next.id, 2)
    return
  }
  if (next.status === 'REVIEW_REQUIRED') {
    fillReview(next)
    restoreReview()
    phase.value = 'review'
    void loadImage(next.id)
    return
  }
  if (next.status === 'FAILED') {
    phase.value = 'failed'
    error.value = null
    return
  }
  // CONFIRMED / CANCELLED / EXPIRED: 더 이상 검토할 수 없다.
  phase.value = 'closed'
}

function fillReview(next: ReceiptDto) {
  amountText.value = next.totalAmount !== null && next.totalAmount > 0 ? String(next.totalAmount) : ''
  spentOn.value = next.transactionDate && next.transactionDate <= today ? next.transactionDate : ''
  merchantName.value = next.merchantName ?? ''
}

async function loadImage(receiptId: string) {
  try {
    const blob = await getReceiptImage(tripId.value, receiptId)
    if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
    imageUrl.value = URL.createObjectURL(blob)
    imageExpired.value = false
  } catch (failure) {
    imageExpired.value = failure instanceof ApiError && failure.status === 410
  }
}

function lowConfidence(field: string) {
  const value = receipt.value?.confidence?.[field]
  return typeof value === 'number' && value < LOW_CONFIDENCE
}

/** 읽지 못해 비어 있는 항목의 안내. 채우면 사라진다. */
const missingNotes = computed(() => {
  const read = receipt.value
  const futureDate = !!read?.transactionDate && read.transactionDate > today
  return {
    amount:
      !amountText.value && !(read?.totalAmount && read.totalAmount > 0)
        ? '금액을 읽지 못했어요. 결제한 금액을 입력해 주세요.'
        : null,
    date: spentOn.value
      ? null
      : futureDate
        ? `읽은 날짜(${read.transactionDate})가 오늘보다 늦어요. 영수증을 보고 골라 주세요.`
        : !read?.transactionDate
          ? '날짜를 읽지 못했어요. 영수증을 보고 골라 주세요.'
          : null,
    merchantName:
      !merchantName.value && !read?.merchantName ? '상호를 읽지 못했어요. 비워 두어도 기록할 수 있어요.' : null,
  }
})

const foreignCurrency = computed(() => {
  const currency = receipt.value?.currency
  return currency && currency !== 'KRW' ? currency : null
})

/* ---------- 실패 · 취소 ---------- */

async function retryOcr() {
  const current = receipt.value
  if (!current || busy.value) return
  busy.value = true
  error.value = null
  try {
    // 재시도 의도마다 새 키 (sendWithTransportRetry가 같은 의도 안에서만 같은 키를 재사용)
    const summary = await retryReceipt(tripId.value, current.id, newIdempotencyKey())
    await waitForOcr(current.id, summary.pollAfterSeconds)
  } catch (failure) {
    if (failure instanceof ApiError && failure.code === 'RECEIPT_NOT_RETRYABLE') {
      applyReceipt(await getReceipt(tripId.value, current.id))
    } else {
      error.value = '다시 시도하지 못했어요. 잠시 후 다시 눌러 주세요.'
    }
  } finally {
    busy.value = false
  }
}

const confirmingCancel = ref(false)

/** 서버에서 지울 영수증이 정해져 있으면 확인을 받고, 아직 읽는 중이라 모르면 화면만 나간다. */
function askCancel() {
  if (receipt.value) confirmingCancel.value = true
  else leave()
}

async function cancel() {
  const current = receipt.value
  if (!current || busy.value) return
  busy.value = true
  try {
    await cancelReceipt(tripId.value, current.id)
    toast.show('영수증을 취소했어요.')
  } catch (failure) {
    if (failure instanceof ApiError && failure.code === 'TRIP_PERMISSION_DENIED') {
      confirmingCancel.value = false
      receipt.value = { ...current, canDelete: false }
      toast.show('올린 사람과 여행을 만든 사람만 취소할 수 있어요.')
      busy.value = false
      void tripStore.refreshCurrent().catch(() => undefined)
      return
    }
    // 이미 확정된 영수증은 취소할 수 없다(소비는 이미 만들어짐).
    if (failure instanceof ApiError && failure.code === 'RECEIPT_ALREADY_CONFIRMED') {
      toast.show('이미 기록된 영수증이에요.')
    } else if (!(failure instanceof ApiError && failure.status === 404)) {
      confirmingCancel.value = false
      toast.show('영수증을 취소하지 못했어요. 다시 시도해 주세요.')
      busy.value = false
      return
    }
  }
  confirmingCancel.value = false
  busy.value = false
  leave()
}

function manualEntry() {
  pollAbort?.abort()
  void router.replace('/record')
}

/* ---------- 검토 · 확정 ---------- */

const targetOptions = computed<TargetOption[]>(() => [
  ...places.value.map((p) => ({
    key: `place:${p.id}`,
    target: { kind: 'place', id: p.id } as RecordTarget,
    name: p.name,
    sub: p.plannedCost !== null ? `예상 ${formatWon(p.plannedCost)} · 쓴 돈 ${formatWon(p.spent)}` : `쓴 돈 ${formatWon(p.spent)}`,
    img: p.imageUrl,
    icon: p.performanceId ? ('ticket' as const) : ('pin' as const),
  })),
  ...COMMON_COST_ORDER.map((key) => ({
    key: `common:${key}`,
    target: { kind: 'common', id: key } as RecordTarget,
    name: COMMON_COSTS[key].name,
    sub: '여행 공통 비용',
    img: null,
    icon: COMMON_COSTS[key].icon,
  })),
])
const targetKey = computed(() => (target.value ? `${target.value.kind}:${target.value.id}` : null))

function attractionIdOf(placeId: string) {
  return places.value.find((place) => place.id === placeId)?.attractionId ?? null
}

function selectTarget(next: RecordTarget) {
  target.value = next
  if (next.kind === 'common') return categoryChoice.followTarget(next)
  const place = places.value.find((item) => item.id === next.id)
  categoryChoice.followTarget({
    kind: 'place',
    attractionId: place?.attractionId ?? null,
    performanceId: place?.performanceId ?? null,
  })
}

const amount = computed(() => {
  const digits = amountText.value.replace(/[^\d]/g, '')
  return digits ? Number(digits) : 0
})

const CONFIRM_MESSAGES: Record<string, string> = {
  EXPENSE_DATE_IN_FUTURE: '미래 날짜에는 기록할 수 없어요.',
  INVALID_TRIP_PLACE: '선택한 장소가 여행에서 빠졌어요. 다시 골라 주세요.',
  VALIDATION_ERROR: '입력한 내용을 다시 확인해 주세요.',
  TRIP_COMPLETED: '완료한 여행이라 기록할 수 없어요.',
  RECEIPT_NOT_READY: '영수증 상태가 바뀌었어요. 최신 상태를 불러왔어요.',
  IDEMPOTENCY_KEY_REUSED: '같은 요청이 다른 내용으로 처리된 적이 있어요. 내역을 확인해 주세요.',
}

const FIELD_OF_REQUEST: Record<string, ReviewField> = {
  amount: 'amount',
  spentOn: 'date',
  merchantName: 'merchantName',
  tripPlaceId: 'target',
  category: 'category',
  memo: 'memo',
}

/** 서버 오류가 특정 입력 항목 때문이면 그 항목 */
function confirmErrorField(failure: unknown): ReviewField | null {
  if (!(failure instanceof ApiError)) return null
  if (failure.code === 'EXPENSE_DATE_IN_FUTURE') return 'date'
  if (failure.code === 'INVALID_TRIP_PLACE') return 'target'
  if (failure.code !== 'VALIDATION_ERROR') return null
  const field = Object.keys(failure.fieldErrors()).find((key) => key in FIELD_OF_REQUEST)
  return field ? FIELD_OF_REQUEST[field] : null
}

async function confirm() {
  const current = receipt.value
  if (!current || busy.value) return
  clearError()
  if (amount.value <= 0 || !Number.isSafeInteger(amount.value)) setError('원화 금액을 입력해 주세요.', 'amount')
  else if (!target.value) setError('어디에 썼는지 골라 주세요.', 'target')
  else if (!spentOn.value) setError('영수증의 날짜를 골라 주세요.', 'date')
  else if (spentOn.value > today) setError('오늘까지의 날짜를 골라 주세요.', 'date')
  if (error.value || !target.value) {
    await reveal(reviewRef.value)
    return
  }

  busy.value = true
  try {
    await categoryChoice.settle()
    const body: ReceiptConfirmInput = {
      amount: amount.value,
      spentOn: spentOn.value,
      category: category.value,
      tripPlaceId: target.value.kind === 'place' ? target.value.id : null,
      memo: memo.value.trim() || null,
      merchantName: merchantName.value.trim() || null,
    }
    const result = await confirmReceipt(tripId.value, current.id, body, confirmKeys.keyFor(body))
    confirmKeys.reset()
    tripStore.applyExpense(result.expense)
    await router.replace({ path: '/done', query: { type: 'record', id: result.expense.id } })
  } catch (failure) {
    if (failure instanceof ApiError && failure.code === 'RECEIPT_ALREADY_CONFIRMED' && failure.expenseId) {
      // 이미 확정됨: 기존 소비를 보여주고 두 번째 소비를 만들지 않는다.
      confirmKeys.reset()
      await tripStore.loadExpense(tripId.value, failure.expenseId).catch(() => undefined)
      await router.replace({ path: '/done', query: { type: 'record', id: failure.expenseId } })
      return
    }
    if (!isUncertainResult(failure)) confirmKeys.reset()
    await tripStore.checkTripAfterNotFound(failure)
    const code = failure instanceof ApiError ? failure.code : null
    if (code === 'RECEIPT_NOT_READY') applyReceipt(await getReceipt(tripId.value, current.id).catch(() => current))
    if (code === 'INVALID_TRIP_PLACE') {
      target.value = null
      void tripStore.refreshCurrent().catch(() => undefined)
    }
    setError(
      (code && CONFIRM_MESSAGES[code]) ||
        (isUncertainResult(failure)
          ? '연결이 불안정해 결과를 확인하지 못했어요. 다시 누르면 같은 기록으로 안전하게 다시 보내요.'
          : '기록하지 못했어요. 다시 시도해 주세요.'),
      confirmErrorField(failure),
    )
    await reveal(reviewRef.value)
  } finally {
    busy.value = false
  }
}

/* ---------- 진입 ---------- */

onMounted(async () => {
  const id = typeof route.query.id === 'string' ? route.query.id : null
  if (!id) {
    void loadUnsettled()
    return
  }
  phase.value = 'processing'
  try {
    applyReceipt(await getReceipt(tripId.value, id))
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404) {
      phase.value = 'closed'
      await tripStore.checkTripAfterNotFound(failure)
    } else {
      phase.value = 'loadError'
    }
  }
})

onBeforeUnmount(() => {
  pollAbort?.abort()
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
})

/** 서버가 읽기에 실패한 이유별 안내. 상태 확인만 실패했으면 null */
const failureGuide = computed(() =>
  receipt.value?.status === 'FAILED' ? ocrFailureGuide(receipt.value.ocrErrorCode) : null,
)

const FAILURE_ACTIONS = {
  manual: { label: '직접 기록하기', run: manualEntry },
  retry: { label: '다시 시도', run: retryOcr },
  reupload: { label: '사진 다시 올리기', run: () => void router.replace('/receipt') },
}
const failureActions = computed(() => failureGuide.value?.actions ?? (['manual'] as const))

const closedText = computed(() => {
  switch (receipt.value?.status) {
    case 'CONFIRMED':
      return '이미 소비로 기록된 영수증이에요.'
    case 'CANCELLED':
      return '취소한 영수증이에요.'
    case 'EXPIRED':
      return '확인 기간(7일)이 지나 영수증이 만료됐어요.'
    default:
      return '영수증을 찾을 수 없어요.'
  }
})
</script>

<template>
  <FullScreenLayout>
    <!-- 뒤로가기는 영수증을 지우지 않는다. 확정 전 영수증은 서버 영수증 목록으로 이 화면과 내역 화면에서 이어서 확인할 수 있다. -->
    <SubPageHeader title="영수증으로 기록" @back="leave" />

    <div v-if="trip.status === 'COMPLETED'" class="center no-scrollbar">
      <h2>완료한 여행이에요</h2>
      <p>완료한 여행에는 영수증을 올릴 수 없어요.</p>
      <button type="button" class="secondary" @click="leave">돌아가기</button>
    </div>

    <!-- 1. 사진 고르기 -->
    <div v-else-if="phase === 'pick' || phase === 'uploading'" class="center no-scrollbar">
      <h2>영수증 사진을 올려 주세요</h2>
      <p>금액·날짜·상호를 읽어 드려요. 저장 전에 직접 확인할 수 있어요.</p>
      <label class="primary file" :class="{ disabled: busy }">
        {{ phase === 'uploading' ? '올리는 중…' : '카메라로 촬영' }}
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" :disabled="busy" @change="onFile" />
      </label>
      <label class="secondary file" :class="{ disabled: busy }">
        앨범에서 선택
        <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="busy" @change="onFile" />
      </label>
      <p class="hint">JPG·PNG·WebP, 10MB·4,000만 화소 이하</p>
      <p v-if="isTripShared(trip)" class="hint">함께하는 사람 모두 이 사진을 볼 수 있어요.</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="button" class="link" @click="manualEntry">카메라를 쓸 수 없나요? 직접 기록하기</button>

      <section v-if="unsettled.length > 0 || unsettledError" class="unsettled" aria-label="확인을 기다리는 영수증">
        <h3>확인을 기다리는 영수증 <span>{{ unsettled.length }}</span></h3>
        <p v-if="unsettledError" class="note" role="alert">
          영수증 목록을 불러오지 못했어요.
          <button type="button" class="inline-link" :disabled="unsettledLoading" @click="loadUnsettled">다시 시도</button>
        </p>
        <button
          v-for="item in unsettled"
          :key="item.id"
          type="button"
          class="unsettled-item"
          :disabled="busy"
          @click="openUnsettled(item)"
        >
          <span class="ellipsis">{{ unsettledTitle(item) }}</span>
          <small>{{ formatMonthDay(seoulISODate(item.uploadedAt)) }} {{ uploaderText(item) }} · {{ UNSETTLED_LABELS[item.status] }}</small>
        </button>
      </section>
    </div>

    <!-- 2. OCR 대기 -->
    <div v-else-if="phase === 'processing'" class="center no-scrollbar">
      <span class="spinner" aria-hidden="true" />
      <h2>영수증을 읽고 있어요</h2>
      <p>보통 몇 초면 끝나요.</p>
      <button type="button" class="secondary" :disabled="busy" @click="askCancel">취소</button>
    </div>

    <!-- 3. 실패 -->
    <div v-else-if="phase === 'failed'" class="center no-scrollbar">
      <!-- 상태 확인이나 재시도 요청이 실패했으면 그 이유(error)를 먼저 보여 준다. -->
      <h2>{{ (!error && failureGuide?.title) || '영수증을 읽지 못했어요' }}</h2>
      <p>{{ error ?? failureGuide?.text }}</p>
      <button
        v-for="(action, index) in failureActions"
        :key="action"
        type="button"
        :class="index === 0 ? 'primary' : 'secondary'"
        :disabled="busy"
        @click="FAILURE_ACTIONS[action].run"
      >
        {{ FAILURE_ACTIONS[action].label }}
      </button>
      <button v-if="canCancel" type="button" class="link" :disabled="busy" @click="askCancel">영수증 취소</button>
      <p v-else class="hint">영수증 취소는 올린 사람과 여행을 만든 사람만 할 수 있어요.</p>
    </div>

    <!-- 4. 검토 -->
    <template v-else-if="phase === 'review'">
      <div ref="reviewRef" class="review no-scrollbar">
        <img v-if="imageUrl" :src="imageUrl" alt="올린 영수증" class="receipt-image" />
        <p v-else-if="imageExpired" class="note">영수증 이미지는 보관 기간이 지나 삭제됐어요.</p>

        <p v-if="receipt?.possibleDuplicate" class="warn" role="status">
          이미 올린 영수증과 비슷해요. 같은 소비가 두 번 기록되지 않았는지 확인해 주세요.
        </p>
        <p v-if="foreignCurrency" class="warn" role="status">
          {{ foreignCurrency }} 영수증이에요. 실제로 결제된 원화 금액으로 고쳐 주세요.
        </p>

        <div class="fields">
          <label>
            <span>금액(원) <em v-if="lowConfidence('totalAmount')">확인 필요</em></span>
            <input
              v-model="amountText"
              inputmode="numeric"
              placeholder="0"
              :class="{ low: lowConfidence('totalAmount') }"
              data-field="amount"
              :aria-invalid="errorField === 'amount'"
              :aria-describedby="missingNotes.amount ? 'amount-missing' : undefined"
            />
          </label>
          <p v-if="missingNotes.amount" id="amount-missing" class="missing">{{ missingNotes.amount }}</p>
          <label>
            <span>날짜 <em v-if="lowConfidence('transactionDate')">확인 필요</em></span>
            <input
              v-model="spentOn"
              type="date"
              :max="today"
              :class="{ low: lowConfidence('transactionDate') }"
              data-field="date"
              :aria-invalid="errorField === 'date'"
              :aria-describedby="missingNotes.date ? 'date-missing' : undefined"
            />
          </label>
          <p v-if="missingNotes.date" id="date-missing" class="missing">{{ missingNotes.date }}</p>
          <label>
            <span>상호 <em v-if="lowConfidence('merchantName')">확인 필요</em></span>
            <input
              v-model="merchantName"
              maxlength="200"
              placeholder="상호 (선택)"
              :class="{ low: lowConfidence('merchantName') }"
              data-field="merchantName"
              :aria-invalid="errorField === 'merchantName'"
              :aria-describedby="missingNotes.merchantName ? 'merchant-missing' : undefined"
            />
          </label>
          <p v-if="missingNotes.merchantName" id="merchant-missing" class="missing">{{ missingNotes.merchantName }}</p>
        </div>

        <div class="group" :class="{ invalid: errorField === 'target' }" data-field="target">
          <h3>어디에 썼나요?</h3>
          <TargetOptionItem
            v-for="t in targetOptions"
            :key="t.key"
            :option="t"
            :selected="targetKey === t.key"
            @select="selectTarget(t.target)"
          />
          <!-- 저장 장소의 관광 이미지(D15)를 보여 줄 때 출처를 함께 표시한다. -->
          <TourApiAttribution v-if="targetOptions.some((t) => t.img)" class="attribution" />
          <PerformanceAttribution v-if="places.some((p) => p.performanceId)" class="attribution" />
        </div>

        <div class="group" :class="{ invalid: errorField === 'category' }" data-field="category">
          <h3>소비 유형</h3>
          <div class="cats">
            <ChipButton v-for="c in CATEGORY_ORDER" :key="c" tone="brand" :selected="category === c" @click="categoryChoice.choose(c)">
              {{ EXPENSE_CATEGORIES[c].label }}
            </ChipButton>
          </div>
        </div>

        <div class="fields">
          <label>
            메모
            <input
              v-model="memo"
              maxlength="500"
              placeholder="기억하고 싶은 내용 (선택)"
              data-field="memo"
              :aria-invalid="errorField === 'memo'"
            />
          </label>
        </div>
      </div>
      <div class="bottom">
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="button" class="primary" :disabled="busy" @click="confirm">{{ busy ? '기록 중…' : '이 내용으로 기록하기' }}</button>
        <button v-if="canCancel" type="button" class="link" :disabled="busy" @click="askCancel">영수증 취소</button>
        <p v-else class="cancel-note">영수증 취소는 올린 사람과 여행을 만든 사람만 할 수 있어요.</p>
      </div>
    </template>

    <!-- 5. 종료/오류 -->
    <div v-else class="center no-scrollbar">
      <h2>{{ phase === 'loadError' ? '영수증을 불러오지 못했어요' : closedText }}</h2>
      <button type="button" class="secondary" @click="router.replace('/history')">내역 보기</button>
      <button type="button" class="link" @click="router.replace('/receipt')">새 영수증 올리기</button>
    </div>

    <ConfirmSheet
      v-if="confirmingCancel && phase !== 'closed'"
      title="이 영수증을 취소할까요?"
      subtitle="취소한 영수증은 되돌릴 수 없어요."
      confirm-label="영수증 취소하기"
      cancel-label="돌아가기"
      :pending="busy"
      @confirm="cancel"
      @close="confirmingCancel = false"
    >
      <p>올린 사진과 읽은 금액·날짜·상호가 지워지고, 소비 기록은 만들어지지 않아요.</p>
      <p>다시 기록하려면 사진을 새로 올리거나 직접 입력해 주세요.</p>
    </ConfirmSheet>
  </FullScreenLayout>
</template>

<style scoped>
.unsettled {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
}
.unsettled h3 span {
  color: var(--color-brand);
}
.unsettled-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--color-bg);
  text-align: left;
  font-size: 15px;
  font-weight: 600;
}
.unsettled-item small {
  font-size: 12px;
  font-weight: 500;
  color: var(--color-text-faint);
}
.cancel-note {
  padding: 10px 0 4px;
  text-align: center;
  font-size: 13px;
  color: var(--color-text-muted);
}
.inline-link {
  font-weight: 700;
  color: var(--color-brand);
  text-decoration: underline;
}
.center {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 24px 24px max(24px, var(--safe-bottom));
  text-align: center;
}
.center > * {
  flex-shrink: 0;
}
/* 남는 자리가 있을 때만 가운데에 둔다. justify-content: center는 내용이 넘치면 위쪽이 잘려 스크롤로도 볼 수 없다 */
.center > :first-child {
  margin-top: auto;
}
.center > :last-child {
  margin-bottom: auto;
}
.center h2 {
  font-size: 20px;
  font-weight: 800;
}
.center p {
  font-size: 14px;
  color: var(--color-text-muted);
}
.primary,
.secondary {
  width: 100%;
  min-height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
  display: grid;
  place-items: center;
}
.primary {
  background: var(--color-brand);
  color: #fff;
}
.secondary {
  background: var(--color-bg);
}
.primary:disabled,
.file.disabled {
  opacity: 0.5;
}
.file {
  cursor: pointer;
}
.file input {
  display: none;
}
.link {
  min-height: 44px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.hint {
  font-size: 12px !important;
  color: var(--color-text-faint) !important;
}
.spinner {
  align-self: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 4px solid var(--color-track);
  border-top-color: var(--color-brand);
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.review {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 20px 16px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.receipt-image {
  max-height: 220px;
  object-fit: contain;
  border-radius: 14px;
  background: var(--color-bg);
}
.warn {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-notice-text);
  background: var(--color-notice-soft);
  border-radius: 12px;
  padding: 10px 12px;
}
.note {
  font-size: 13px;
  color: var(--color-text-faint);
}
.fields {
  display: grid;
  gap: 12px;
}
.fields label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 15px;
  font-weight: 700;
}
.fields em {
  font-style: normal;
  font-size: 12px;
  color: var(--color-warn);
  margin-left: 6px;
}
.fields input {
  height: 52px;
  border: 0;
  border-radius: 14px;
  padding: 0 14px;
  background: var(--color-bg);
  font-size: 16px;
  width: 100%;
}
.missing {
  margin-top: -4px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-notice-text);
}
.fields input.low {
  outline: 2px solid var(--color-warn);
}
.fields input[aria-invalid='true'] {
  outline: 2px solid var(--color-danger);
}
.invalid h3 {
  color: var(--color-danger);
}
[data-field] {
  scroll-margin-top: 8px;
}
/* 입력칸 위의 이름까지 보이게 한다 */
.fields [data-field] {
  scroll-margin-top: 40px;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
h3 {
  font-size: 15px;
  font-weight: 700;
}
.cats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.bottom {
  flex: none;
  padding: 8px 16px calc(12px + var(--safe-bottom));
  border-top: 1px solid #f0f2f1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.error {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-danger);
  background: var(--color-danger-soft);
  border-radius: 12px;
  padding: 10px 12px;
}
.attribution {
  padding: 4px 12px 0;
}
</style>
