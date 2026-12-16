<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import AttractionCard from './components/AttractionCard.vue'
import { ATTRACTIONS, REGIONS } from '@/domains/place/mocks'
import type { PlaceType } from '@/domains/place/types'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'

const FILTERS: Array<{ key: PlaceType | 'all'; label: string }> = [
  { key: 'all', label: '전체' },
  { key: '역사·문화', label: '역사·문화' },
  { key: '거리·맛집', label: '거리·맛집' },
  { key: '자연·산책', label: '자연·산책' },
]

const router = useRouter()
const { trip } = storeToRefs(useTripStore())
const { savedIds } = useSavedPlaces()

const query = ref('')
const region = ref<string>(REGIONS.includes(trip.value.region as (typeof REGIONS)[number]) ? (trip.value.region as string) : REGIONS[0])
const filter = ref<PlaceType | 'all'>('all')

const results = computed(() => {
  const q = query.value.trim()
  return ATTRACTIONS.filter(
    (a) =>
      a.region === region.value &&
      (filter.value === 'all' || a.type === filter.value) &&
      (!q || a.name.includes(q) || a.description.includes(q)),
  )
})

function openDetail(id: string) {
  router.push({ query: { sheet: 'place', id } })
}
</script>

<template>
  <div class="explore">
    <div class="top">
      <h1>어디로 떠나볼까요?</h1>
      <label class="search">
        <AppIcon name="search" :size="20" class="search-icon" />
        <input v-model="query" type="search" placeholder="관광지 이름으로 검색" aria-label="관광지 검색" />
        <button v-if="query" type="button" class="clear" aria-label="검색어 지우기" @click="query = ''">
          <span><AppIcon name="close" :size="12" :stroke-width="3" /></span>
        </button>
      </label>
    </div>

    <div class="regions" role="tablist" aria-label="지역">
      <button
        v-for="r in REGIONS"
        :key="r"
        type="button"
        role="tab"
        class="region"
        :class="{ active: r === region }"
        :aria-selected="r === region"
        @click="region = r"
      >
        {{ r }}
      </button>
    </div>

    <div class="filters no-scrollbar">
      <ChipButton v-for="f in FILTERS" :key="f.key" :selected="filter === f.key" @click="filter = f.key">
        {{ f.label }}
      </ChipButton>
    </div>

    <div class="list">
      <span class="count">{{ results.length }}곳 · TourAPI를 가정한 가상 목록</span>
      <AttractionCard
        v-for="a in results"
        :key="a.id"
        :attraction="a"
        :saved="savedIds.has(a.id)"
        :disabled="trip.completed"
        @detail="openDetail(a.id)"
        @add="openDetail(a.id)"
      />
      <div v-if="results.length === 0" class="empty">
        <b>찾는 장소가 보이지 않나요?</b>
        <p>{{ region }} 표본만 제공하는 시연이에요.<br />검색어나 필터를 바꿔 보세요.</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.explore {
  display: flex;
  flex-direction: column;
}
.top {
  padding: 4px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
h1 {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.9px;
  line-height: 1.35;
}
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 52px;
  border-radius: 16px;
  background: var(--color-surface);
  padding: 0 8px 0 16px;
  color: var(--color-text-faint);
}
.search-icon {
  flex: none;
}
.search input {
  flex: 1;
  height: 100%;
  border: 0;
  background: none;
  outline: none;
  font-size: 16px;
  color: var(--color-text);
}
.search input::-webkit-search-cancel-button {
  display: none;
}
.clear {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
}
.clear span {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #c3cbc7;
  color: #fff;
  display: grid;
  place-items: center;
}

.regions {
  display: flex;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--color-line);
}
.region {
  min-height: 48px;
  padding: 0 12px;
  font-size: 16px;
  font-weight: 500;
  color: var(--color-text-faint);
}
.region.active {
  font-weight: 700;
  color: var(--color-text);
  box-shadow: inset 0 -2px 0 var(--color-text);
}

.filters {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 12px 16px 4px;
}

.list {
  padding: 8px 16px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.count {
  font-size: 13px;
  color: var(--color-text-faint);
}
.empty {
  padding: 40px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.empty b {
  font-size: 16px;
}
.empty p {
  font-size: 14px;
  color: var(--color-text-faint);
  line-height: 1.6;
}
</style>
