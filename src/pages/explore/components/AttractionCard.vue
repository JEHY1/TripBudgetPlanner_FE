<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import PlaceThumb from '@/domains/place/components/PlaceThumb.vue'
import type { Attraction } from '@/domains/place/types'

defineProps<{ attraction: Attraction; saved: boolean; disabled: boolean }>()
const emit = defineEmits<{ detail: []; add: [] }>()
</script>

<template>
  <article class="card-row">
    <button type="button" class="main" @click="emit('detail')">
      <span class="thumb"><PlaceThumb :src="attraction.image" :alt="attraction.name" /></span>
      <span class="text">
        <small class="type">{{ attraction.type ?? '관광지' }}</small>
        <b class="name">{{ attraction.name }}</b>
        <span v-if="attraction.description" class="desc">{{ attraction.description }}</span>
      </span>
    </button>
    <button
      type="button"
      class="add"
      :class="{ saved }"
      :disabled="disabled && !saved"
      :aria-label="saved ? `${attraction.name} 담은 장소 보기` : `${attraction.name} 담기`"
      @click="emit('add')"
    >
      <AppIcon :name="saved ? 'check' : 'plus'" :size="20" :stroke-width="2.2" />
    </button>
  </article>
</template>

<style scoped>
.card-row {
  background: var(--color-surface);
  border-radius: var(--radius-item);
  padding: 12px;
  display: flex;
  gap: 12px;
  align-items: center;
}
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 12px;
  align-items: center;
  text-align: left;
}
.thumb {
  position: relative;
  flex: none;
  width: 84px;
  height: 84px;
  border-radius: 14px;
  overflow: hidden;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.type {
  font-size: 12px;
  color: var(--color-brand);
  font-weight: 600;
}
.name {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.4px;
}
.desc {
  font-size: 13px;
  color: var(--color-text-muted);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.add {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--color-brand);
  color: #fff;
}
.add.saved {
  background: var(--color-brand-soft);
  color: var(--color-brand);
}
.add:disabled {
  background: var(--color-track);
  color: var(--color-text-hint);
}
</style>
