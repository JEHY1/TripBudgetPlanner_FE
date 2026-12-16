<script setup lang="ts">
defineProps<{
  donutBackground: string
  topCategory: string
  rows: Array<{ key: string; name: string; color: string; pct: string; amountText: string }>
}>()
</script>

<template>
  <div class="donut-row">
    <div class="donut" :style="{ background: donutBackground }">
      <div class="hole"><span>최다 소비</span><b>{{ topCategory }}</b></div>
    </div>
    <div class="legend">
      <div v-for="c in rows" :key="c.key" class="legend-row">
        <i :style="{ background: c.color }" />
        <span class="ellipsis">{{ c.name }}</span>
        <b>{{ c.pct }}</b>
      </div>
    </div>
  </div>
  <div class="amounts">
    <div v-for="c in rows" :key="c.key" class="amount-row">
      <span>{{ c.name }}</span><b>{{ c.amountText }}</b>
    </div>
    <p v-if="rows.length === 0" class="empty">기록한 소비가 없어요.</p>
  </div>
</template>

<style scoped>
.donut-row {
  display: flex;
  align-items: center;
  gap: 18px;
}
.donut {
  flex: none;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  display: grid;
  place-items: center;
}
.hole {
  width: 78px;
  height: 78px;
  border-radius: 50%;
  background: var(--color-surface);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.hole span {
  font-size: 11px;
  color: var(--color-text-faint);
}
.hole b {
  font-size: 13px;
}
.legend {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.legend-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
.legend-row i {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.legend-row span {
  flex: 1;
  min-width: 0;
}
.legend-row b {
  flex: none;
}
.amounts {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--color-line-soft);
  padding-top: 6px;
}
.amount-row {
  display: flex;
  justify-content: space-between;
  padding: 8px 0;
  font-size: 14px;
}
.amount-row span {
  color: var(--color-text-body);
}
.empty {
  padding: 12px 0;
  font-size: 13px;
  color: var(--color-text-faint);
}
</style>
