<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import AmountEntryLayout from '@/shared/components/form/AmountEntryLayout.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import LeaveConfirmSheet from '@/shared/components/overlay/LeaveConfirmSheet.vue'
import TargetOptionItem from './components/TargetOptionItem.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import { useRecordForm, type RecordDraft } from './composables/useRecordForm'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { CATEGORY_ORDER, EXPENSE_CATEGORIES } from '@/domains/expense/constants'
import { useRecorder } from '@/domains/expense/composables/useRecorder'
import { isTripOwner } from '@/domains/trip/types'
import { useSessionDraft } from '@/domains/auth/composables/useSessionDraft'
import { useLeaveConfirm } from '@/shared/composables/useLeaveConfirm'
import { useStepRoute } from '@/shared/composables/useStepRoute'
import { useToast } from '@/shared/composables/useToast'
import { ApiError } from '@/shared/api/client'
import { deleteReceiptImage, getReceipt, getReceiptImage } from '@/domains/receipt/api'

const QUICK_ADDS = [
  { label: '+5천', value: 5_000 },
  { label: '+1만', value: 10_000 },
  { label: '+5만', value: 50_000 },
  { label: '+10만', value: 100_000 },
]

const route = useRoute()
const router = useRouter()
const tripStore = useTripStore()
const { trip } = storeToRefs(tripStore)
const toast = useToast()

const form = useRecordForm({
  expenseId: route.query.id as string | undefined,
  placeId: route.query.place as string | undefined,
})
const { amountInput } = form

/* 1 = 금액, 2 = 장소·유형·날짜·메모. 새 기록은 금액에서, 수정은 내용에서 시작한다. */
const steps = useStepRoute({
  base: form.isEdit ? 2 : 1,
  last: () => 2,
  canEnter: (target) => target === 1 || amountInput.amount.value > 0,
})
const { step, finishing } = steps
const step2Ref = ref<HTMLElement | null>(null)

const leaving = useLeaveConfirm(() => trip.value.status !== 'COMPLETED' && form.isDirty())

/* 세션이 만료되거나 새로고침해도 이어서 쓴다 */
const draft = useSessionDraft<RecordDraft>(form.snapshot)
draft.keepOnReload(form.isDirty)
draft.restore(form.restore)
steps.ensureEnterable()

const targetLine = computed(() => (form.selectedPlace.value ? `${form.selectedPlace.value.attraction.name}에서` : trip.value.name))

function leave() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}

function onBack() {
  if (step.value === 2 && !form.isEdit) steps.goTo(1)
  else if (step.value === 1 && form.isEdit) steps.goTo(2)
  else leave()
}

async function onSave() {
  if (finishing.value) return
  const id = await form.save()
  if (!id) {
    await form.revealError(step2Ref.value)
    return
  }
  leaving.allow()
  if (form.isEdit) {
    toast.show('기록을 수정했어요.')
    leave()
  } else {
    await steps.finish({ path: '/done', query: { type: 'record', id } })
  }
}

/* 영수증으로 만든 기록: 이미지 보기 · 이미지만 삭제 */
const receiptSheet = ref(false)
const receiptImageUrl = ref<string | null>(null)
const receiptImageState = ref<'loading' | 'ready' | 'expired' | 'error'>('loading')
const deletingImage = ref(false)
/** 사진은 올린 사람과 만든 사람만 지운다. 멤버가 아직 확인하지 못했으면 null */
const canDeleteImage = ref<boolean | null>(null)
const tripId = trip.value.id
const { recorderOf } = useRecorder()
const recorder = computed(() => (form.editingExpense ? recorderOf(form.editingExpense)?.name : null))

/** 만든 사람은 언제나 지울 수 있어 묻지 않는다. 확인하지 못했으면 누르게 두고 서버의 답을 따른다. */
async function checkImageDeletable(receiptId: string) {
  canDeleteImage.value = isTripOwner(trip.value) ? true : null
  if (canDeleteImage.value) return
  canDeleteImage.value = await getReceipt(tripId, receiptId).then((receipt) => receipt.canDelete !== false, () => true)
}

async function openReceipt() {
  const receiptId = form.editingExpense?.receiptId
  if (!receiptId) return
  receiptSheet.value = true
  receiptImageState.value = 'loading'
  void checkImageDeletable(receiptId)
  try {
    const blob = await getReceiptImage(tripId, receiptId)
    if (receiptImageUrl.value) URL.revokeObjectURL(receiptImageUrl.value)
    receiptImageUrl.value = URL.createObjectURL(blob)
    receiptImageState.value = 'ready'
  } catch (failure) {
    receiptImageState.value = failure instanceof ApiError && failure.status === 410 ? 'expired' : 'error'
  }
}

async function removeReceiptImage() {
  const receiptId = form.editingExpense?.receiptId
  if (!receiptId || deletingImage.value) return
  deletingImage.value = true
  try {
    await deleteReceiptImage(tripId, receiptId)
    if (receiptImageUrl.value) URL.revokeObjectURL(receiptImageUrl.value)
    receiptImageUrl.value = null
    receiptImageState.value = 'expired'
    toast.show('영수증 이미지를 삭제했어요. 기록은 그대로 남아요.')
  } catch (failure) {
    if (failure instanceof ApiError && failure.code === 'TRIP_PERMISSION_DENIED') {
      canDeleteImage.value = false
      void tripStore.refreshCurrent().catch(() => undefined)
    } else toast.show('이미지를 삭제하지 못했어요. 다시 시도해 주세요.')
  } finally {
    deletingImage.value = false
  }
}

onBeforeUnmount(() => {
  if (receiptImageUrl.value) URL.revokeObjectURL(receiptImageUrl.value)
})

const confirmDelete = ref(false)
const deleting = ref(false)
async function deleteExpense() {
  if (!form.editingExpense || deleting.value) return
  deleting.value = true
  try {
    await tripStore.deleteExpense(form.editingExpense.id)
    confirmDelete.value = false
    leaving.allow()
    toast.show('기록을 삭제했어요.')
    leave()
  } catch (failure) {
    confirmDelete.value = false
    const code = failure instanceof ApiError ? failure.code : null
    toast.show(
      code === 'VERSION_CONFLICT'
        ? '다른 곳에서 이 기록이 바뀌었어요. 최신 내용을 확인한 뒤 다시 삭제해 주세요.'
        : code === 'TRIP_COMPLETED'
          ? '완료한 여행의 기록은 삭제할 수 없어요.'
          : code === 'NETWORK_ERROR'
            ? '네트워크 연결을 확인하고 다시 시도해 주세요.'
            : '기록을 삭제하지 못했어요. 다시 시도해 주세요.',
      3200,
    )
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <FullScreenLayout>
    <template v-if="trip.status === 'COMPLETED'">
      <SubPageHeader title="기록 조회" @back="leave" />
      <div class="read-only">
        <h2>{{ trip.name }}은(는) 완료된 여행이에요.</h2>
        <p>완료한 여행의 소비 기록은 조회만 할 수 있어요.</p>
        <button type="button" @click="router.replace('/history')">내역 보기</button>
        <button type="button" @click="router.replace('/report')">리포트 보기</button>
      </div>
    </template>
    <template v-else>
    <SubPageHeader :back-icon="step === 1 && !form.isEdit ? 'close' : 'back'" :back-label="step === 1 && !form.isEdit ? '닫기' : '뒤로'" @back="onBack">
      <span class="header-text">{{ form.isEdit ? '기록 수정' : '소비 기록' }}</span>
      <button v-if="form.isEdit" type="button" class="delete" @click="confirmDelete = true">삭제</button>
    </SubPageHeader>

    <!-- STEP 1. 금액 -->
    <AmountEntryLayout v-if="step === 1" @press="amountInput.press">
      <p class="target-line">{{ targetLine }}</p>
      <h2>얼마를 썼나요?</h2>
      <div class="amount ellipsis" :class="{ empty: amountInput.amount.value === 0 }">{{ amountInput.text.value }}</div>
      <p class="hint">{{ form.hint.value }}</p>
      <button v-if="!form.isEdit" type="button" class="receipt-entry" @click="router.push('/receipt')">영수증으로 기록하기</button>
      <div class="spacer" />
      <div class="quick no-scrollbar">
        <button v-for="q in QUICK_ADDS" :key="q.label" type="button" @click="amountInput.add(q.value)">{{ q.label }}</button>
      </div>
      <template #footer>
        <button type="button" class="primary" :disabled="amountInput.amount.value === 0" @click="steps.goTo(2)">다음</button>
      </template>
    </AmountEntryLayout>

    <!-- STEP 2. 장소 · 유형 · 날짜 · 메모 -->
    <template v-else>
      <div ref="step2Ref" class="step2 no-scrollbar">
        <button type="button" class="amount-summary" data-field="amount" @click="steps.goTo(1)">
          <b>{{ amountInput.text.value }}</b><span>금액 수정</span>
        </button>

        <div class="group" :class="{ invalid: form.errorField.value === 'target' }" data-field="target">
          <h3>어디에 썼나요?</h3>
          <TargetOptionItem
            v-for="t in form.targetOptions.value"
            :key="t.key"
            :option="t"
            :selected="form.targetKey.value === t.key"
            @select="form.selectTarget(t.target)"
          />
          <!-- 저장 장소의 관광 이미지(D15)를 보여 줄 때 출처를 함께 표시한다. -->
          <TourApiAttribution v-if="form.targetOptions.value.some((t) => t.img)" class="attribution" />
          <PerformanceAttribution v-if="form.hasPerformance.value" class="attribution" />
        </div>

        <div class="group" :class="{ invalid: form.errorField.value === 'category' }" data-field="category">
          <h3>소비 유형</h3>
          <div class="cats">
            <ChipButton
              v-for="c in CATEGORY_ORDER"
              :key="c"
              tone="brand"
              :selected="form.category.value === c"
              class="cat"
              @click="form.chooseCategory(c)"
            >
              {{ EXPENSE_CATEGORIES[c].label }}
            </ChipButton>
          </div>
        </div>

        <div v-if="form.editingExpense?.merchantName" class="merchant">
          <h3>영수증 상호</h3>
          <p>{{ form.editingExpense.merchantName }}</p>
        </div>

        <div v-if="recorder" class="merchant">
          <h3>기록한 사람</h3>
          <p>{{ recorder }}</p>
        </div>

        <div class="fields">
          <label>
            날짜
            <input
              v-model="form.date.value"
              type="date"
              :max="form.today"
              data-field="date"
              :aria-invalid="form.errorField.value === 'date'"
            />
          </label>
          <label>
            메모
            <input
              v-model="form.memo.value"
              maxlength="500"
              placeholder="기억하고 싶은 내용 (선택)"
              data-field="memo"
              :aria-invalid="form.errorField.value === 'memo'"
            />
          </label>
        </div>
        <button v-if="form.editingExpense?.receiptId" type="button" class="receipt-entry" @click="openReceipt">영수증 보기</button>
        <p v-if="form.outOfRange.value" class="note">여행 기간 외 소비로 전체 결산에 포함돼요.</p>
      </div>
      <div class="bottom bordered">
        <p v-if="form.error.value" role="alert" class="error">{{ form.error.value }}</p>
        <button type="button" class="primary" :disabled="form.pending.value || finishing" @click="onSave">
          {{ form.pending.value || finishing ? '저장 중…' : form.isEdit ? '수정 완료' : '기록하기' }}
        </button>
      </div>
    </template>

    <BottomSheet v-if="receiptSheet" title="영수증" subtitle="확정 후 30일이 지나면 이미지는 자동으로 삭제돼요." @close="receiptSheet = false">
      <img v-if="receiptImageState === 'ready' && receiptImageUrl" :src="receiptImageUrl" alt="영수증" class="receipt-img" />
      <p v-else class="receipt-note">
        {{
          receiptImageState === 'loading'
            ? '불러오는 중이에요…'
            : receiptImageState === 'expired'
              ? '영수증 이미지는 삭제됐어요. 기록은 그대로 남아 있어요.'
              : '이미지를 불러오지 못했어요.'
        }}
      </p>
      <p v-if="receiptImageState === 'ready' && canDeleteImage === false" class="receipt-note">
        사진은 올린 사람과 여행을 만든 사람만 삭제할 수 있어요.
      </p>
      <template #footer>
        <button
          v-if="receiptImageState === 'ready' && canDeleteImage"
          type="button"
          class="secondary"
          :disabled="deletingImage"
          @click="removeReceiptImage"
        >
          이미지만 삭제하기
        </button>
      </template>
    </BottomSheet>

    <ConfirmSheet
      v-if="confirmDelete"
      title="이 기록을 삭제할까요?"
      subtitle="삭제한 기록은 되돌릴 수 없어요."
      confirm-label="삭제하기"
      :pending="deleting"
      @confirm="deleteExpense"
      @close="confirmDelete = false"
    />
    <LeaveConfirmSheet v-if="leaving.asking.value" @leave="leaving.confirmLeave" @stay="leaving.stay" />
    </template>
  </FullScreenLayout>
</template>

<style scoped>
.header-text {
  flex: 1;
  font-size: 15px;
  color: var(--color-text-muted);
  font-weight: 500;
}
.delete {
  min-height: 44px;
  padding: 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-danger);
}

.receipt-entry {
  align-self: flex-start;
  min-height: 40px;
  padding: 0 14px;
  margin-top: 12px;
  border-radius: var(--radius-pill);
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-size: 14px;
  font-weight: 700;
}
.receipt-img {
  width: 100%;
  max-height: 50vh;
  object-fit: contain;
  border-radius: 12px;
}
.receipt-note {
  font-size: 14px;
  color: var(--color-text-muted);
  padding: 12px 0;
}
.target-line {
  font-size: 15px;
  color: var(--color-brand);
  font-weight: 600;
}
h2 {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.8px;
  margin-top: 2px;
}
.amount {
  /* 화면을 200% 확대한 너비에서도 9자리 금액이 잘리지 않게 한다 */
  font-size: min(38px, 12vw);
  font-weight: 800;
  letter-spacing: -1.4px;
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
.spacer {
  flex: 1;
}
.quick {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  margin: 0 -24px;
  padding: 0 24px 8px;
}
.quick button {
  flex: none;
  min-height: 40px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--color-bg);
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-sub);
}
.bottom {
  flex: none;
  padding: 8px 16px calc(12px + var(--safe-bottom));
}
.bottom.bordered {
  border-top: 1px solid #f0f2f1;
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
.primary:disabled {
  opacity: 0.35;
}
.secondary {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  background: var(--color-bg);
  font-size: 16px;
  font-weight: 700;
}
.read-only {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
}
.read-only h2 {
  font-size: 20px;
}
.read-only p {
  color: var(--color-text-muted);
  font-size: 14px;
}
.read-only button {
  min-height: 48px;
  border-radius: 14px;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-weight: 700;
}

.step2 {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 20px 16px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.amount-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  text-align: left;
}
.amount-summary b {
  white-space: nowrap;
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -1.1px;
}
.amount-summary span {
  font-size: 14px;
  color: var(--color-brand);
  font-weight: 600;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.merchant {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.merchant p {
  font-size: 16px;
  color: var(--color-text-sub);
  overflow-wrap: anywhere;
}
h3 {
  font-size: 15px;
  font-weight: 700;
}
.cats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.cat:not(.selected) {
  background: var(--color-bg);
}
.fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.fields label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 15px;
  font-weight: 700;
}
.fields input {
  height: 52px;
  border: 0;
  border-radius: 14px;
  padding: 0 14px;
  background: var(--color-bg);
  font-size: 16px;
  font-weight: 500;
  width: 100%;
}
.note {
  font-size: 13px;
  color: var(--color-text-faint);
  margin-top: -8px;
}
.error {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-danger);
  background: var(--color-danger-soft);
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 8px;
}
.invalid h3 {
  color: var(--color-danger);
}
.fields input[aria-invalid='true'] {
  outline: 2px solid var(--color-danger);
}
[data-field] {
  scroll-margin-top: 8px;
}
/* 입력칸 위의 이름까지 보이게 한다 */
.fields [data-field] {
  scroll-margin-top: 40px;
}
.attribution {
  padding: 4px 12px 0;
}
</style>
