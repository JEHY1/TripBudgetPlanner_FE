<script setup lang="ts">
defineProps<{
  cols: Array<{ key: string; label: string; full: string; short: string; h: string; color: string; amountText: string }>
}>()
</script>

<template>
  <div class="chart">
    <div v-for="d in cols" :key="d.key" class="col">
      <b>{{ d.short }}</b>
      <div class="bar" :style="{ height: d.h, background: d.color }" />
    </div>
  </div>
  <div class="labels">
    <span v-for="d in cols" :key="d.key">{{ d.label }}</span>
  </div>
  <div class="rows">
    <div v-for="d in cols" :key="d.key" class="row">
      <span>{{ d.full }}</span><b>{{ d.amountText }}</b>
    </div>
  </div>
</template>

<style scoped>
.chart {
  height: 180px;
  display: flex;
  align-items: flex-end;
  gap: 16px;
  padding: 0 8px;
  border-bottom: 1px solid var(--color-line-soft);
}
.col {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}
.col b {
  font-size: 12px;
}
.bar {
  width: 100%;
  max-width: 56px;
  border-radius: 10px 10px 4px 4px;
  transition: height 0.3s;
}
.labels {
  display: flex;
  gap: 16px;
  padding: 0 8px;
  margin-top: -6px;
}
.labels span {
  flex: 1;
  text-align: center;
  font-size: 12px;
  color: var(--color-text-muted);
}
.rows {
  display: flex;
  flex-direction: column;
}
.row {
  display: flex;
  justify-content: space-between;
  padding: 8px 0;
  font-size: 14px;
  border-top: 1px solid var(--color-bg);
}
.row span {
  color: var(--color-text-body);
}
</style>
