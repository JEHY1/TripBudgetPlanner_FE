<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useToast } from '@/shared/composables/useToast'

const { message } = useToast()
</script>

<template>
  <Teleport defer to="#overlay-root">
    <div v-if="message" role="status" class="toast">
      <AppIcon name="check" :size="18" :stroke-width="2.6" color="#7fd1bd" class="icon" />
      {{ message }}
    </div>
  </Teleport>
</template>

<style scoped>
.toast {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: calc(var(--nav-height) + var(--safe-bottom) + 16px);
  z-index: 90;
  pointer-events: none !important;
  background: rgba(23, 32, 29, 0.92);
  color: #fff;
  border-radius: 16px;
  padding: 14px 16px;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  animation: etFade 0.2s;
  pointer-events: none;
}
.icon {
  flex: none;
}
</style>
