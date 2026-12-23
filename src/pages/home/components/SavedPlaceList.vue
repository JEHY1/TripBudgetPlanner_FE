<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import PlaceThumb from '@/domains/place/components/PlaceThumb.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import { placeSheetQuery } from '@/domains/place/placeSheet'
import type { SavedPlaceView } from '@/domains/place/composables/useSavedPlaces'
import { formatMonthDay } from '@/shared/utils/date'
import { formatNumber, toPercentWidth } from '@/shared/utils/format'

const props = defineProps<{
  places: SavedPlaceView[]
  completed: boolean
  canMarkVisited: boolean
  /** 소비 내역을 불러오지 못해 장소마다 쓴 돈을 모르는지 */
  spentUnknown?: boolean
}>()
const emit = defineEmits<{
  more: []
  /** 상세 시트를 여는 주소의 쿼리 */
  detail: [query: { sheet: string; id: string }]
  toggleVisit: [tripPlaceId: string]
}>()

function openDetail(place: SavedPlaceView) {
  const query = placeSheetQuery(place)
  if (query) emit('detail', query)
}

function amountsOf(p: SavedPlaceView) {
  if (props.spentUnknown) return p.plannedCost !== null ? `예상 비용 ${formatNumber(p.plannedCost)}원` : '예상 비용 미정'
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

    <div class="rail no-scrollbar" data-tour="places">
      <div v-for="p in places" :key="p.id" class="place">
        <!-- 관광 이미지(D15)는 덧씌우지 않는다: 방문 버튼은 이미지 밖(이름 줄)에 둔다. -->
        <div class="thumb">
          <button
            type="button"
            class="thumb-btn"
            aria-label="상세보기"
            :disabled="!placeSheetQuery(p)"
            @click="openDetail(p)"
          >
            <PlaceThumb :src="p.attraction.image" :alt="p.attraction.name" :icon-size="26" :icon="p.performanceId ? 'ticket' : 'pin'" />
          </button>
        </div>
        <div class="info">
          <div class="name-row">
            <b class="name ellipsis">{{ p.attraction.name }}</b>
            <button
              v-if="!completed"
              type="button"
              class="visit"
              :disabled="p.visit !== 'visited' && !canMarkVisited"
              :aria-label="p.visit === 'visited' ? '방문 기록 취소' : '방문 완료로 표시'"
              :aria-pressed="p.visit === 'visited'"
              @click="emit('toggleVisit', p.id)"
            >
              <span class="visit-dot" :class="{ on: p.visit === 'visited' }">
                <AppIcon name="check" :size="12" :stroke-width="3" />
              </span>
            </button>
          </div>
          <span v-if="!completed && p.visit === 'planned' && p.visitedOn" class="planned">
            {{ formatMonthDay(p.visitedOn) }} 방문 예정
          </span>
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
    <TourApiAttribution v-if="places.some((p) => !p.performanceId)" class="attribution" />
    <PerformanceAttribution v-if="places.some((p) => p.performanceId)" class="attribution" />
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
.name-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.name-row .name {
  flex: 1;
  min-width: 0;
}
.visit {
  flex: none;
  width: 44px;
  height: 44px;
  margin: -11px -11px -11px -6px;
  display: grid;
  place-items: center;
}
.visit-dot {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--color-track);
  color: #fff;
  transition: background 0.15s;
}
.visit-dot.on {
  background: var(--color-brand);
}
.visit:disabled .visit-dot {
  opacity: 0.5;
}
.attribution {
  padding: 0 20px;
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
.planned {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-brand);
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
