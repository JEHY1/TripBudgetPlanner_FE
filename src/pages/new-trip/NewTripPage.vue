<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import NumberKeypad from '@/shared/components/form/NumberKeypad.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { REGIONS } from '@/domains/place/mocks'
import { useAmountInput } from '@/shared/composables/useAmountInput'
import { diffDays, todayISO } from '@/shared/utils/date'

const TOTAL_STEPS = 3

const router = useRouter()
const tripStore = useTripStore()

const step = ref(1)
const name = ref('')
const region = ref<string | null>(null)
const startDate = ref(todayISO())
const endDate = ref(todayISO())
const budget = useAmountInput(0)
const error = ref<string | null>(null)

const progress = computed(() => `${(step.value / TOTAL_STEPS) * 100}%`)
const nightsText = computed(() => {
  const days = diffDays(startDate.value, endDate.value)
  if (Number.isNaN(days) || days < 0) return '오는 날을 가는 날 이후로 골라 주세요'
  return days === 0 ? '당일치기 여행이에요' : `${days}박 ${days + 1}일 여행이에요`
})

function validate(): boolean {
  error.value = null
  if (step.value === 1 && !name.value.trim()) error.value = '여행 이름을 입력해 주세요.'
  if (step.value === 2 && (!startDate.value || !endDate.value || endDate.value < startDate.value)) {
    error.value = '여행 기간을 다시 확인해 주세요.'
  }
  return error.value === null
}

function create(withBudget: boolean) {
  tripStore.createTrip({
    name: name.value.trim(),
    region: region.value,
    startDate: startDate.value,
    endDate: endDate.value,
    budget: withBudget && budget.amount.value > 0 ? budget.amount.value : null,
  })
  router.replace({ path: '/done', query: { type: 'trip' } })
}

function next() {
  if (!validate()) return
  if (step.value < TOTAL_STEPS) step.value++
  else create(true)
}

function back() {
  error.value = null
  if (step.value > 1) step.value--
  else if (window.history.state?.back) router.back()
  else router.replace('/')
}

function toggleRegion(r: string) {
  region.value = region.value === r ? null : r
}
</script>

<template>
  <FullScreenLayout>
    <SubPageHeader @back="back">
      <div class="progress"><div :style="{ width: progress }" /></div>
      <span class="step-label">{{ step }}/{{ TOTAL_STEPS }}</span>
    </SubPageHeader>

    <div v-if="step === 1" class="body">
      <h2>어떤 여행을<br />떠나나요?</h2>
      <label class="name-field">
        여행 이름
        <input v-model="name" maxlength="100" placeholder="예: 경주 1박 2일 여행" />
      </label>
      <div class="regions">
        <span>대표 지역 (선택)</span>
        <div class="chips">
          <ChipButton
            v-for="r in REGIONS"
            :key="r"
            size="lg"
            tone="brand"
            class="region-chip"
            :selected="region === r"
            @click="toggleRegion(r)"
          >
            {{ r }}
          </ChipButton>
        </div>
      </div>
    </div>

    <div v-else-if="step === 2" class="body">
      <h2>언제 떠나나요?</h2>
      <div class="dates">
        <label>가는 날<input v-model="startDate" type="date" /></label>
        <label>오는 날<input v-model="endDate" type="date" :min="startDate" /></label>
      </div>
      <div class="nights">{{ nightsText }}</div>
    </div>

    <template v-else>
      <div class="body budget">
        <h2>전체 예산은<br />얼마로 할까요?</h2>
        <div class="amount" :class="{ empty: budget.amount.value === 0 }">{{ budget.text.value }}</div>
        <p class="hint">예산 없이도 소비를 기록할 수 있어요.</p>
      </div>
      <NumberKeypad class="keypad" @press="budget.press" />
    </template>

    <div class="bottom">
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <button type="button" class="primary" @click="next">{{ step === TOTAL_STEPS ? '여행 만들기' : '다음' }}</button>
      <button v-if="step === TOTAL_STEPS" type="button" class="skip" @click="create(false)">나중에 정할게요</button>
    </div>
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
.body.budget {
  gap: 0;
  overflow: visible;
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
  font-size: 36px;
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
.keypad {
  flex: none;
  padding: 0 8px;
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
