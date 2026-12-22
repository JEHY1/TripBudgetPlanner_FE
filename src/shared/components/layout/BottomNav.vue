<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { IconName } from '@/shared/components/icon/icons'

export interface NavItem {
  key: string
  label: string
  icon: IconName
  to: string
}

defineProps<{
  items: NavItem[]
  activeKey: string
  /** 가운데 강조 버튼 (예: 소비 기록) */
  centerLabel: string
}>()

const emit = defineEmits<{ center: [] }>()
</script>

<template>
  <nav class="bottom-nav" aria-label="주요 화면">
    <template v-for="(item, index) in items" :key="item.key">
      <button v-if="index === 2" type="button" class="center" data-tour="record" :aria-label="centerLabel" @click="emit('center')">
        <span class="center-btn"><AppIcon name="plus" :stroke-width="2.4" /></span>
      </button>
      <RouterLink
        :to="item.to"
        :data-tour="['history', 'report'].includes(item.key) ? item.key : undefined"
        class="tab"
        :class="{ active: item.key === activeKey }"
        :aria-current="item.key === activeKey ? 'page' : undefined"
      >
        <AppIcon :name="item.icon" />
        {{ item.label }}
      </RouterLink>
    </template>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: absolute;
  inset: auto 0 0;
  z-index: 26;
  height: calc(var(--nav-height) + var(--safe-bottom));
  padding-bottom: var(--safe-bottom);
  background: var(--color-surface);
  border-top: 1px solid #e9ecea;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  align-items: start;
}

.tab {
  height: var(--nav-height);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  color: #a4aca8;
  font-size: 11px;
  font-weight: 600;
  text-decoration: none;
}
.tab.active {
  color: var(--color-text);
}

.center {
  height: var(--nav-height);
  display: grid;
  place-items: center;
}
.center-btn {
  width: 52px;
  height: 44px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  display: grid;
  place-items: center;
  box-shadow: 0 4px 12px rgba(19, 120, 108, 0.3);
}
</style>
