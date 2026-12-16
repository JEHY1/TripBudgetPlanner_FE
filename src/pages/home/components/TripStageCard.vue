<script setup lang="ts">
defineProps<{
  title: string
  sub: string
  action: string
  tone: 'brand' | 'neutral'
}>()
const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <section class="stage" :class="tone">
    <div class="text">
      <b>{{ title }}</b>
      <span>{{ sub }}</span>
    </div>
    <button type="button" class="btn" @click="emit('action')">{{ action }}</button>
  </section>
</template>

<style scoped>
.stage {
  border-radius: var(--radius-card);
  padding: 16px 16px 16px 20px;
  display: flex;
  align-items: center;
  gap: 12px;
}
.stage.brand {
  background: var(--color-brand-soft);
}
.stage.neutral {
  background: var(--color-surface);
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.text b {
  font-size: 15px;
  font-weight: 700;
}
.text span {
  font-size: 13px;
  color: var(--color-text-body);
}
.btn {
  flex: none;
  min-height: 44px;
  padding: 0 16px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
</style>
