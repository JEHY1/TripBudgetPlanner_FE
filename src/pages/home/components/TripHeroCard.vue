<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  image: string | null
  dayChip: string
  region: string | null
  dates: string
  nights: string
}>()

const imageFailed = ref(false)
watch(
  () => props.image,
  () => (imageFailed.value = false),
)
</script>

<template>
  <section class="hero">
    <img
      v-if="image && !imageFailed"
      :src="image"
      :alt="region ? `${region} 여행 대표 이미지` : '여행 대표 이미지'"
      class="hero-img"
      @error="imageFailed = true"
    />
    <div class="shade" />
    <span class="chip">{{ dayChip }}</span>
    <div class="meta">
      <div class="meta-main">
        <span class="region">{{ region ?? '지역 미정' }}</span>
        <b class="dates">{{ dates }}</b>
      </div>
      <span class="nights">{{ nights }}</span>
    </div>
  </section>
</template>

<style scoped>
.hero {
  position: relative;
  height: 148px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background: radial-gradient(120% 90% at 80% 10%, #2d7d70 0%, var(--color-brand-deep) 55%, #12443d 100%);
  color: #fff;
}
.hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(10, 30, 26, 0) 30%, rgba(10, 30, 26, 0.72) 100%);
}
.chip {
  position: absolute;
  top: 14px;
  left: 14px;
  padding: 5px 10px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.94);
  color: var(--color-brand);
  font-size: 12px;
  font-weight: 700;
}
.meta {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 14px;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 8px;
}
.meta-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.region,
.nights {
  font-size: 12px;
  opacity: 0.9;
}
.nights {
  flex: none;
}
.dates {
  font-size: 15px;
  font-weight: 600;
}
</style>
