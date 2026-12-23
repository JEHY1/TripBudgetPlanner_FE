<script setup lang="ts">
defineProps<{
  completed: boolean
  initialText: string
  /** 최초 예산이 있어 비교할 수 있는지. 없으면 "최초 계획 ○○보다"를 쓰지 않는다. */
  comparable: boolean
  budgetText: string
  spentText: string
  diffText: string
  diffColor: string
}>()
</script>

<template>
  <section class="card summary">
    <span class="badge" :class="{ final: completed }">{{ completed ? '최종 결산' : '중간 점검' }}</span>
    <p v-if="comparable" class="lead">최초 계획 {{ initialText }}보다</p>
    <b class="diff" :style="{ color: diffColor }">{{ diffText }}</b>
    <div class="tiles">
      <div class="tile"><span>최초 예산</span><b class="ellipsis">{{ initialText }}</b></div>
      <div class="tile"><span>현재 예산</span><b class="ellipsis">{{ budgetText }}</b></div>
      <div class="tile"><span>기록 소비</span><b class="ellipsis">{{ spentText }}</b></div>
    </div>
  </section>
</template>

<style scoped>
.summary {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.badge {
  align-self: flex-start;
  font-size: 12px;
  font-weight: 700;
  padding: 4px 9px;
  border-radius: var(--radius-pill);
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
}
.badge.final {
  background: var(--color-brand-soft);
  color: var(--color-brand);
}
.lead {
  font-size: 14px;
  color: var(--color-text-muted);
  margin-top: 8px;
}
.diff {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.9px;
  line-height: 1.3;
  text-wrap: pretty;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}
.tile {
  background: var(--color-surface-sub);
  border-radius: 14px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tile span {
  font-size: 12px;
  color: var(--color-text-faint);
}
.tile b {
  font-size: 13px;
  font-weight: 700;
}
</style>
