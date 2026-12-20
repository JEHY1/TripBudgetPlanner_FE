<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import AttractionCard from './components/AttractionCard.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import ChatEntryCard from '@/domains/chat/components/ChatEntryCard.vue'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { shortRegionName } from '@/domains/place/regionName'
import { useAttractionSearch } from './composables/useAttractionSearch'
import { useCoastingTap } from './composables/useCoastingTap'

const router = useRouter()
const tripStore = useTripStore()
const { trip, regions, regionsLoading, regionsError, attractionTypes, attractionTypesError } = storeToRefs(tripStore)
const { savedIds } = useSavedPlaces()

const query = ref('')
const regionId = ref('')
const filterTypeId = ref('')

onMounted(async () => {
  await Promise.allSettled([tripStore.loadRegions(), tripStore.loadAttractionTypes()])
})

watch(
  [regions, () => trip.value.regionId],
  () => {
    if (trip.value.regionId && regions.value.some((region) => region.id === trip.value.regionId)) {
      regionId.value = trip.value.regionId
    } else if (!regionId.value || !regions.value.some((region) => region.id === regionId.value)) {
      regionId.value = regions.value[0]?.id ?? ''
    }
  },
  { immediate: true },
)

// 위에서 지역을 정한 뒤에 만들어야 첫 진입의 지역으로 바로 목록을 부른다.
const { results, total, hasMore, searching, searchError, loadingMore, loadMoreError, search, loadMore } =
  useAttractionSearch(regionId, filterTypeId, query)

/* 선택한 지역 탭이 줄 가운데에 보이게 한다. 세로 스크롤은 건드리지 않는다. */
const regionBar = ref<HTMLElement | null>(null)
watch(
  [regionId, regions, regionBar],
  () => {
    const bar = regionBar.value
    const tab = bar?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!bar || !tab) return
    const offset = tab.getBoundingClientRect().left - bar.getBoundingClientRect().left
    bar.scrollLeft += offset - (bar.clientWidth - tab.offsetWidth) / 2
  },
  { flush: 'post' },
)

/* 관성 스크롤 중의 누름도 담기 버튼으로 받는다(Chrome은 스크롤만 멈추고 click을 보내지 않는다). */
const list = ref<HTMLElement | null>(null)
useCoastingTap(list, '.add')

function retryAttractionTypes() {
  void tripStore.loadAttractionTypes(true).catch(() => undefined)
}

function openDetail(id: string) {
  router.push({ query: { sheet: 'place', id } })
}

async function retryRegions() {
  try {
    await tripStore.loadRegions(true)
  } catch {
    return
  }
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

    <div v-if="regions.length" ref="regionBar" class="regions" role="tablist" aria-label="지역">
      <button
        v-for="r in regions"
        :key="r.id"
        type="button"
        role="tab"
        class="region"
        :class="{ active: r.id === regionId }"
        :aria-selected="r.id === regionId"
        :disabled="regionsLoading"
        @click="regionId = r.id"
      >
        {{ shortRegionName(r.name) }}
      </button>
    </div>
    <p v-if="regionsError && regions.length" class="status error" role="alert">
      지역 목록을 새로고침하지 못했어요.
      <button type="button" @click="retryRegions">다시 시도</button>
    </p>
    <p v-else-if="!regions.length && regionsLoading" class="status">지역 목록을 불러오는 중이에요.</p>
    <p v-else-if="!regions.length" class="status error" role="alert">
      지역 목록을 사용할 수 없어요.
      <button type="button" @click="retryRegions">다시 시도</button>
    </p>

    <div v-if="regions.length" class="filters no-scrollbar" role="tablist" aria-label="관광지 유형">
      <ChipButton
        :selected="filterTypeId === ''"
        role="tab"
        :aria-selected="filterTypeId === ''"
        @click="filterTypeId = ''"
      >
        전체
      </ChipButton>
      <ChipButton
        v-for="type in attractionTypes"
        :key="type.id"
        role="tab"
        :selected="filterTypeId === type.id"
        :aria-selected="filterTypeId === type.id"
        @click="filterTypeId = type.id"
      >
        {{ type.name }}
      </ChipButton>
    </div>
    <p v-if="attractionTypesError" class="status error" role="alert">
      관광지 유형을 불러오지 못했어요.
      <button type="button" @click="retryAttractionTypes">다시 시도</button>
    </p>

    <div ref="list" class="list">
      <div class="list-head">
        <span v-if="total !== null" class="count">{{ total.toLocaleString('ko-KR') }}곳</span>
        <TourApiAttribution v-if="results.length" />
      </div>
      <p v-if="searching" class="status">관광지를 찾고 있어요.</p>
      <p v-if="searchError" class="status error" role="alert">
        {{ searchError }}
        <button type="button" @click="search">다시 시도</button>
      </p>
      <AttractionCard
        v-for="a in results"
        :key="a.id"
        :attraction="a"
        :saved="savedIds.has(a.id)"
        :disabled="trip.status === 'COMPLETED'"
        @detail="openDetail(a.id)"
        @add="openDetail(a.id)"
      />
      <p v-if="loadMoreError" class="status error" role="alert">{{ loadMoreError }}</p>
      <button v-if="hasMore" type="button" class="more" :disabled="loadingMore" @click="loadMore">
        {{
          loadingMore
            ? '불러오는 중이에요…'
            : `더 보기 (${results.length.toLocaleString('ko-KR')} / ${(total ?? 0).toLocaleString('ko-KR')})`
        }}
      </button>
      <div v-if="total === 0" class="empty">
        <b>찾는 장소가 보이지 않나요?</b>
        <p>검색어나 필터를 바꿔 보세요.</p>
      </div>
      <ChatEntryCard v-if="total === 0" />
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
  overflow-x: auto;
  scrollbar-width: none;
}
/* 마우스만 쓰는 PC에서는 가로로 밀 수단이 필요하므로 스크롤바를 보여 준다. */
@media (hover: hover) and (pointer: fine) {
  .regions {
    scrollbar-width: thin;
  }
}
.region {
  flex: none;
  white-space: nowrap;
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
.list-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}
.count {
  font-size: 13px;
  color: var(--color-text-faint);
}
.more {
  min-height: 48px;
  border-radius: var(--radius-btn);
  background: var(--color-surface);
  color: var(--color-brand);
  font-size: 15px;
  font-weight: 700;
}
.more:disabled {
  opacity: 0.6;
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
.status {
  padding: 8px 16px;
  color: var(--color-text-muted);
  font-size: 13px;
}
.status.error {
  color: var(--color-danger);
}
.status button {
  margin-left: 6px;
  color: var(--color-brand);
  font-weight: 700;
}
</style>
