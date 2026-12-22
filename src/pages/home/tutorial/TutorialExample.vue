<script setup>
import BudgetSummaryCard from '../components/BudgetSummaryCard.vue'
import QuickActions from '../components/QuickActions.vue'
import TripMembersCard from '../components/TripMembersCard.vue'

/** 여행이 없을 때 튜토리얼이 가리킬 예시 화면. 지어낸 값만 보여 주고 서버에는 아무것도 만들지 않는다. */
defineProps({
  /** 홈의 바로가기와 같은 항목 */
  actions: { type: Array, required: true },
  sharing: { type: Boolean, required: true },
})
</script>

<template>
  <section class="example" aria-label="예시 화면">
    <p class="label"><b>예시</b> 여행을 만들면 이렇게 보여요</p>
    <BudgetSummaryCard
      data-tour="budget"
      label="남은 예산"
      amount="240,000원"
      line="남은 3일 동안 하루 80,000원씩 쓸 수 있어요."
      color="var(--color-brand)"
      rate-width="20%"
      spent-text="60,000원"
      budget-text="300,000원"
    />
    <QuickActions :actions="actions" />
    <TripMembersCard v-if="sharing" data-tour="members" title="함께하기" sub="함께 여행할 사람을 초대해 보세요" />
  </section>
</template>

<style scoped>
.example {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.label {
  font-size: 13px;
  color: var(--color-text-muted);
}
.label b {
  margin-right: 4px;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 12px;
}
</style>
