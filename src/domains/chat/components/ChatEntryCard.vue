<script setup>
import AppIcon from '@/shared/components/icon/AppIcon.vue'
</script>

<template>
  <RouterLink to="/chat" class="entry">
    <span class="icon"><AppIcon name="chat" :size="22" /></span>
    <span class="text">
      <b>여행 도우미에게 물어보기</b>
      <small>비 올 때 갈 곳, 축제, 앱 사용법을 AI가 알려 드려요</small>
    </span>
    <AppIcon name="chevronRight" :size="18" :stroke-width="2" class="arrow" />
  </RouterLink>
</template>

<style scoped>
.entry {
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: var(--radius-item);
  background: var(--color-surface);
  color: var(--color-text);
  text-decoration: none;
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
