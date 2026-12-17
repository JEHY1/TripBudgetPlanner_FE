<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import PlaceThumb from '@/domains/place/components/PlaceThumb.vue'
import type { SavedPlaceView } from '@/domains/place/composables/useSavedPlaces'
import { formatNumber, toPercentWidth } from '@/shared/utils/format'

defineProps<{ places: SavedPlaceView[]; completed: boolean; canMarkVisited: boolean }>()
const emit = defineEmits<{
  more: []
  detail: [attractionId: string]
  toggleVisit: [tripPlaceId: string]
}>()

function amountsOf(p: SavedPlaceView) {
  return p.plannedCost !== null
    ? `${formatNumber(p.spent)} / ${formatNumber(p.plannedCost)}원`
    : `${formatNumber(p.spent)}원 · 예상 비용 미정`
}
</script>

<template>
  <section class="card places">
    <div class="head">
      <h2>담은 장소 <span class="count">{{ places.length }}</span></h2>
      <button type="button" class="link" @click="emit('more')">
        더 담기<AppIcon name="chevronRight" :size="16" :stroke-width="2" />
      </button>
    </div>

    <div class="rail no-scrollbar">
      <div v-for="p in places" :key="p.id" class="place">
        <div class="thumb">
          <button
            type="button"
            class="thumb-btn"
            aria-label="상세보기"
            :disabled="!p.attractionId"
            @click="p.attractionId && emit('detail', p.attractionId)"
          >
            <PlaceThumb :src="p.attraction.image" :alt="p.attraction.name" :icon-size="26" />
          </button>
          <button
            v-if="!completed"
            type="button"
            class="visit"
            :disabled="!p.visitedOn && !canMarkVisited"
            :aria-label="p.visitedOn ? '방문 기록 취소' : '방문 완료로 표시'"
            :aria-pressed="!!p.visitedOn"
            @click="emit('toggleVisit', p.id)"
          >
            <span class="visit-dot" :class="{ on: p.visitedOn }">
              <AppIcon name="check" :size="14" :stroke-width="3" />
            </span>
          </button>
        </div>
        <div class="info">
          <b class="name ellipsis">{{ p.attraction.name }}</b>
          <span class="amounts ellipsis">{{ amountsOf(p) }}</span>
          <div class="track">
            <div class="bar" :class="{ over: p.over }" :style="{ width: toPercentWidth(p.ratio) }" />
          </div>
        </div>
      </div>

      <button type="button" class="add" @click="emit('more')">
        <AppIcon name="plus" :size="22" :stroke-width="1.8" />장소 담기
      </button>
    </div>
  </section>
</template>

<style scoped>
.places {
  padding: 18px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 12px 0 20px;
  margin-top: -8px;
}
h2 {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.4px;
}
.count {
  color: var(--color-brand);
}
.link {
  min-height: 44px;
  padding: 0 8px;
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 13px;
  color: var(--color-text-muted);
}

.rail {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 0 20px;
  scroll-snap-type: x mandatory;
  scroll-padding: 0 20px;
}
.place {
  flex: none;
  width: 148px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  scroll-snap-align: start;
}
.thumb {
  position: relative;
  width: 148px;
  height: 108px;
  border-radius: var(--radius-thumb);
  overflow: hidden;
  background: var(--color-brand-soft);
}
.thumb-btn {
  position: absolute;
  inset: 0;
}
.visit {
  position: absolute;
  top: 0;
  right: 0;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
}
.visit-dot {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(23, 32, 29, 0.32);
  color: #fff;
  border: 1.5px solid rgba(255, 255, 255, 0.9);
  transition: background 0.15s;
}
.visit-dot.on {
  background: var(--color-brand);
}

.info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0 2px;
}
.name {
  font-size: 14px;
  font-weight: 600;
}
.amounts {
  font-size: 12px;
  color: var(--color-text-muted);
}
.track {
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--color-track);
  overflow: hidden;
}
.bar {
  height: 100%;
  background: #6fb59f;
}
.bar.over {
  background: var(--color-warn);
}

.add {
  flex: none;
  width: 108px;
  height: 108px;
  border-radius: var(--radius-thumb);
  border: 1.5px dashed var(--color-dash);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
  scroll-snap-align: start;
}
</style>
