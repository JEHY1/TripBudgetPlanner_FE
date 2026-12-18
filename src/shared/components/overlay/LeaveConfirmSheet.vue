<script setup lang="ts">
import ConfirmSheet from './ConfirmSheet.vue'

const emit = defineEmits<{ leave: []; stay: [] }>()
</script>

<template>
  <ConfirmSheet
    title="작성을 그만둘까요?"
    subtitle="지금 나가면 작성 중인 내용이 사라져요."
    confirm-label="나가기"
    cancel-label="계속 작성하기"
    @confirm="emit('leave')"
    @close="emit('stay')"
  />
</template>
