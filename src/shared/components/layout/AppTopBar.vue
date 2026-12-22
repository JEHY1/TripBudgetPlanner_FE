<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'

defineProps<{ title: string; unreadCount?: number }>()
const emit = defineEmits<{ titleClick: []; account: []; add: []; notifications: [] }>()
</script>

<template>
  <header class="top-bar" data-tour-fixed>
    <button type="button" class="title" data-tour="trips" @click="emit('titleClick')">
      <span class="title-text ellipsis">{{ title }}</span>
      <AppIcon name="chevronDown" :size="18" :stroke-width="2" class="chevron" />
    </button>
    <button
      type="button"
      class="icon-btn bell"
      data-tour="notifications"
      :aria-label="unreadCount ? `알림 ${unreadCount}개 안 읽음` : '알림'"
      @click="emit('notifications')"
    >
      <AppIcon name="bell" :size="22" :stroke-width="1.8" />
      <span v-if="unreadCount" class="badge" aria-hidden="true">{{ unreadCount > 99 ? '99+' : unreadCount }}</span>
    </button>
    <button type="button" class="account-btn" data-tour="account" @click="emit('account')">계정</button>
    <button type="button" class="icon-btn" data-tour="new-trip" aria-label="새 여행 만들기" @click="emit('add')">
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
  /* 불투명하게 칠한다. 긴 스크롤 영역 위에 backdrop-filter를 두면 스크롤과 화면이 바뀔 때마다 뒤를 다시 흐려 합성해야 한다. */
  background: var(--color-bg);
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
.bell {
  position: relative;
}
.badge {
  position: absolute;
  top: 6px;
  right: 4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: var(--radius-pill);
  background: var(--color-warn);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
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
