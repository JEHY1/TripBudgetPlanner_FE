<script setup lang="ts">
import DeviceFrame from '@/app/layouts/DeviceFrame.vue'
import AppToast from '@/shared/components/feedback/AppToast.vue'
</script>

<template>
  <DeviceFrame>
    <!-- 탭 화면은 레이아웃을 유지하고, 전체 화면 단계형 화면은 쿼리가 바뀌면 새로 그린다 -->
    <RouterView v-slot="{ Component, route }">
      <component :is="Component" :key="route.matched[0]?.path === '/' ? 'tabs' : route.fullPath" />
    </RouterView>
    <AppToast />
  </DeviceFrame>
</template>
