<script setup>
import AppIcon from '@/shared/components/icon/AppIcon.vue'

defineProps({
  title: { type: String, required: true },
  sub: { type: String, required: true },
})
const emit = defineEmits(['open'])
</script>

<template>
  <button type="button" class="members" @click="emit('open')">
    <span class="icon"><AppIcon name="people" :size="22" /></span>
    <span class="text">
      <b>{{ title }}</b>
      <small>{{ sub }}</small>
    </span>
    <AppIcon name="chevronRight" :size="18" :stroke-width="2" class="arrow" />
  </button>
</template>

<style scoped>
.members {
  width: 100%;
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: var(--radius-item);
  background: var(--color-surface);
  text-align: left;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 14px;
  background: var(--color-brand-soft);
  color: var(--color-brand);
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
.text small {
  font-size: 12px;
  line-height: 1.45;
  color: var(--color-text-muted);
}
.arrow {
  flex: none;
  color: var(--color-text-faint);
}
</style>
