<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { IconName } from '@/shared/components/icon/icons'

withDefaults(defineProps<{ title?: string; backIcon?: IconName; backLabel?: string }>(), {
  backIcon: 'back',
  backLabel: '뒤로',
})
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <header class="sub-header">
    <button type="button" class="back" :aria-label="backLabel" @click="emit('back')">
      <AppIcon :name="backIcon" :stroke-width="2" />
    </button>
    <h1 v-if="title">{{ title }}</h1>
    <slot />
  </header>
</template>

<style scoped>
.sub-header {
  flex: none;
  height: var(--header-height);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
}
.back {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
}
h1 {
  font-size: 18px;
  font-weight: 700;
}
</style>
