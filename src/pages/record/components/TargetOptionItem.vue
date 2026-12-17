<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { TargetOption } from '../composables/useRecordForm'

defineProps<{ option: TargetOption; selected: boolean }>()
const emit = defineEmits<{ select: [] }>()
const imgFailed = ref(false)
</script>

<template>
  <button type="button" class="option" :class="{ selected }" role="radio" :aria-checked="selected" @click="emit('select')">
    <span class="thumb">
      <img v-if="option.img && !imgFailed" :src="option.img" alt="" @error="imgFailed = true" />
      <AppIcon v-else :name="option.icon" :size="18" :stroke-width="1.8" />
    </span>
    <span class="text">
      <b>{{ option.name }}</b>
      <small class="ellipsis">{{ option.sub }}</small>
    </span>
    <span class="radio"><AppIcon name="check" :size="13" :stroke-width="3.2" /></span>
  </button>
</template>

<style scoped>
.option {
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 16px;
  text-align: left;
}
.option.selected {
  background: var(--color-brand-soft);
}
.thumb {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  overflow: hidden;
  background: var(--color-bg);
  color: var(--color-brand);
  display: grid;
  place-items: center;
}
.thumb img {
  width: 100%;
  height: 100%;
  /* 관광 이미지(D15): 잘라내지 않고 비율 유지 */
  object-fit: contain;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.text b {
  font-size: 15px;
  font-weight: 600;
}
.text small {
  font-size: 12px;
  color: var(--color-text-faint);
}
.radio {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: transparent;
  border: 2px solid #d3dad6;
  color: #fff;
}
.selected .radio {
  background: var(--color-brand);
  border-color: var(--color-brand);
}
</style>
