<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { TOURAPI_ATTRIBUTION } from '@/domains/place/attribution'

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
/** 대표 이미지는 저장 장소의 관광 이미지(D15)라 덧씌우지 않고 글은 이미지 밖에 둔다. */
const showImage = computed(() => !!props.image && !imageFailed.value)
</script>

<template>
  <section class="hero" :class="{ 'with-image': showImage }">
    <div v-if="showImage" class="photo">
      <img
        :src="image!"
        :alt="region ? `${region} 여행 대표 이미지` : '여행 대표 이미지'"
        class="hero-img"
        @error="imageFailed = true"
      />
    </div>
    <div class="body">
      <span class="chip">{{ dayChip }}</span>
      <div class="meta">
        <div class="meta-main">
          <span class="region">{{ region ?? '지역 미정' }}</span>
          <b class="dates">{{ dates }}</b>
        </div>
        <span class="nights">{{ nights }}</span>
      </div>
      <p v-if="showImage" class="attribution">{{ TOURAPI_ATTRIBUTION }}</p>
    </div>
  </section>
</template>

<style scoped>
.hero {
  border-radius: var(--radius-card);
  overflow: hidden;
  background: radial-gradient(120% 90% at 80% 10%, #2d7d70 0%, var(--color-brand-deep) 55%, #12443d 100%);
  color: #fff;
  display: flex;
  flex-direction: column;
}
.photo {
  height: 148px;
  display: grid;
  place-items: center;
  background: var(--color-brand-soft);
}
.hero-img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;
}
.body {
  min-height: 148px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
}
.with-image .body {
  min-height: 0;
}
.chip {
  align-self: flex-start;
  padding: 5px 10px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.94);
  color: var(--color-brand);
  font-size: 12px;
  font-weight: 700;
}
.meta {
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
.attribution {
  font-size: 11px;
  opacity: 0.75;
}
</style>
