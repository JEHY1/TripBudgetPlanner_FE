<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { AllocRow } from '@/domains/budget/composables/useBudgetAllocations'

defineProps<{ title: string; rows: AllocRow[]; emptyText?: string; readonly?: boolean }>()
const emit = defineEmits<{ select: [row: AllocRow] }>()
</script>

<template>
  <section class="card alloc">
    <h2>{{ title }}</h2>
    <p v-if="rows.length === 0 && emptyText" class="empty">{{ emptyText }}</p>
    <button
      v-for="a in rows"
      :key="`${a.target.kind}:${a.target.id}`"
      type="button"
      class="row"
      :disabled="readonly"
      @click="emit('select', a)"
    >
      <span class="swatch" :style="{ background: a.color }" />
      <span class="body">
        <span class="line">
          <b class="name ellipsis">{{ a.name }}</b>
          <b class="val" :class="{ muted: a.valMuted }">{{ a.val }}</b>
        </span>
        <span class="track"><span class="bar" :class="{ over: a.over }" :style="{ width: a.over ? '100%' : a.barW }" /></span>
        <small>{{ a.sub }}</small>
      </span>
      <AppIcon v-if="!readonly" name="chevronRight" :size="16" :stroke-width="2" color="#b5bdb9" class="chev" />
    </button>
  </section>
</template>

<style scoped>
.alloc {
  padding: 8px 0;
}
h2 {
  font-size: 15px;
  font-weight: 700;
  padding: 12px 20px 4px;
}
.empty {
  padding: 12px 20px;
  font-size: 13px;
  color: var(--color-text-faint);
}
.row {
  width: 100%;
  min-height: 68px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px 10px 20px;
  text-align: left;
}
.row:active {
  background: var(--color-surface-sub);
}
.row:disabled {
  padding-right: 20px;
  cursor: default;
}
.swatch {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.line {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.name {
  font-size: 15px;
  font-weight: 600;
}
.val {
  flex: none;
  font-size: 15px;
}
.val.muted {
  color: var(--color-text-faint);
}
.track {
  display: block;
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--color-track);
  overflow: hidden;
}
.bar {
  display: block;
  height: 100%;
  background: #6fb59f;
}
.bar.over {
  background: var(--color-warn);
}
small {
  font-size: 12px;
  color: var(--color-text-faint);
}
.chev {
  flex: none;
}
</style>
