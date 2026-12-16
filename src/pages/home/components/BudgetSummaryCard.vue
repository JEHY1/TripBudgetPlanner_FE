<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'

defineProps<{
  label: string
  amount: string
  line: string
  color: string
  /** 진행 바 너비 (CSS) */
  rateWidth: string
  spentText: string
  budgetText: string
}>()

const emit = defineEmits<{ manage: [] }>()
</script>

<template>
  <section class="card summary">
    <div class="head">
      <span class="label">{{ label }}</span>
      <button type="button" class="link" @click="emit('manage')">
        예산 관리<AppIcon name="chevronRight" :size="16" :stroke-width="2" />
      </button>
    </div>
    <div class="amount" :style="{ color }">{{ amount }}</div>
    <p class="line">{{ line }}</p>
    <div class="track"><div class="bar" :style="{ width: rateWidth, background: color }" /></div>
    <div class="foot">
      <span>쓴 돈 <b>{{ spentText }}</b></span>
      <span>예산 {{ budgetText }}</span>
    </div>
  </section>
</template>

<style scoped>
.summary {
  padding: 20px 20px 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: -8px -8px 0 0;
}
.label {
  font-size: 14px;
  color: var(--color-text-muted);
  font-weight: 500;
}
.link {
  min-height: 44px;
  padding: 0 8px;
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 13px;
  color: var(--color-text-muted);
  font-weight: 500;
}
.amount {
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -1.2px;
  line-height: 1.15;
}
.line {
  font-size: 14px;
  color: var(--color-text-body);
  line-height: 1.5;
  margin-top: 2px;
  text-wrap: pretty;
}
.track {
  height: 10px;
  border-radius: var(--radius-pill);
  background: var(--color-track);
  overflow: hidden;
  margin-top: 12px;
}
.bar {
  height: 100%;
  border-radius: var(--radius-pill);
  transition: width 0.3s;
}
.foot {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: var(--color-text-muted);
  margin-top: 4px;
}
.foot b {
  color: var(--color-text);
}
</style>
