<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ titleClick: []; account: []; add: [] }>()
</script>

<template>
  <header class="top-bar">
    <button type="button" class="title" @click="emit('titleClick')">
      <span class="title-text ellipsis">{{ title }}</span>
      <AppIcon name="chevronDown" :size="18" :stroke-width="2" class="chevron" />
    </button>
    <button type="button" class="account-btn" @click="emit('account')">계정</button>
    <button type="button" class="icon-btn" aria-label="새 여행 만들기" @click="emit('add')">
      <AppIcon name="plus" :size="22" :stroke-width="1.8" />
    </button>
  </header>
</template>

<style scoped>
.top-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  height: var(--header-height);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px 0 16px;
  background: rgba(242, 244, 243, 0.94);
  backdrop-filter: blur(12px);
}
.title {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 4px;
  text-align: left;
}
.title-text {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.5px;
}
.chevron {
  flex: none;
  color: var(--color-text-faint);
}
.icon-btn {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  color: var(--color-text);
}
.account-btn {
  flex: none;
  min-height: 40px;
  padding: 0 8px;
  color: var(--color-brand-strong);
  font-size: 13px;
  font-weight: 700;
}
</style>
