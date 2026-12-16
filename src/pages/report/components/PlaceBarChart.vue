<script setup lang="ts">
defineProps<{
  rows: Array<{ key: string; name: string; spentText: string; planW: string; spentW: string; color: string; note: string }>
}>()
</script>

<template>
  <div class="legend">
    <span><i class="plan" />계획</span>
    <span><i class="spent" />소비</span>
  </div>
  <div v-for="b in rows" :key="b.key" class="bar-row">
    <div class="head"><b class="name">{{ b.name }}</b><b>{{ b.spentText }}</b></div>
    <div class="track">
      <div class="plan-bar" :style="{ width: b.planW }" />
      <div class="spent-bar" :style="{ width: b.spentW, background: b.color }" />
    </div>
    <small>{{ b.note }}</small>
  </div>
  <p v-if="rows.length === 0" class="empty">담은 장소나 공통 비용이 없어요.</p>
</template>

<style scoped>
.legend {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: var(--color-text-muted);
}
.legend span {
  display: flex;
  align-items: center;
  gap: 4px;
}
.legend i {
  width: 8px;
  height: 8px;
  border-radius: 2px;
}
.legend i.plan {
  background: var(--color-brand-tint);
}
.legend i.spent {
  background: var(--color-brand);
}
.bar-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.head {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
}
.name {
  font-weight: 600;
}
.track {
  position: relative;
  height: 10px;
  border-radius: var(--radius-pill);
  background: var(--color-bg);
  overflow: hidden;
}
.plan-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: var(--radius-pill);
  background: var(--color-brand-tint);
}
.spent-bar {
  position: absolute;
  left: 0;
  top: 3px;
  bottom: 3px;
  border-radius: var(--radius-pill);
}
small {
  font-size: 12px;
  color: var(--color-text-faint);
}
.empty {
  font-size: 13px;
  color: var(--color-text-faint);
}
</style>
