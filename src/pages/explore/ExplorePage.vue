<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import AttractionCard from './components/AttractionCard.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import { useAttractionCatalogStore } from '@/domains/place/stores/attractionCatalogStore'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { searchAttractions } from '@/domains/trip/api'
import { toAttraction } from '@/domains/place/mappers'
import { ApiError } from '@/shared/api/client'
import type { Attraction } from '@/domains/place/types'

const router = useRouter()
const tripStore = useTripStore()
const { trip, regions, regionsLoading, regionsError, attractionTypes, attractionTypesError } = storeToRefs(tripStore)
const { savedIds } = useSavedPlaces()
const catalog = useAttractionCatalogStore()

const query = ref('')
const regionId = ref('')
const filterTypeId = ref('')
const attractions = ref<Attraction[]>([])
const searching = ref(false)
const searchError = ref<string | null>(null)
let searchSequence = 0

const results = computed(() => {
  const q = query.value.trim()
  // 상세·담기에서 404(비활성, D14)를 받은 관광지는 목록을 새로 받기 전에도 빼 둔다.
  return attractions.value.filter(
    (a) => !catalog.isUnavailable(a.id) && (!q || a.name.includes(q) || (a.description ?? '').includes(q)),
  )
})

async function loadAttractions() {
  const sequence = ++searchSequence
  if (!regionId.value) {
    attractions.value = []
    searching.value = false
    searchError.value = null
    return
  }
  searching.value = true
  searchError.value = null
  const catalogRevision = catalog.revision
  try {
    const response = await searchAttractions({
      regionId: regionId.value,
      typeId: filterTypeId.value || undefined,
      keyword: query.value.trim() || undefined,
    })
    if (sequence === searchSequence) {
      attractions.value = response.map((dto) => toAttraction(dto, regions.value, attractionTypes.value))
      // 404 표시 뒤에 시작한 검색 결과만 '다시 제공됨'의 근거로 쓴다.
      if (catalogRevision === catalog.revision) catalog.syncWithResults(attractions.value.map((a) => a.id))
    }
  } catch (cause) {
    if (sequence !== searchSequence) return
    searchError.value =
      cause instanceof ApiError && cause.status === 401
        ? '로그인이 만료됐어요. 다시 로그인한 뒤 검색해 주세요.'
        : '관광지 목록을 불러오지 못했어요.'
  } finally {
    if (sequence === searchSequence) searching.value = false
  }
}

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

watch([regionId, query, filterTypeId], () => void loadAttractions())
// 비활성 관광지(D14) 404를 받으면 목록을 새로 불러온다.
watch(() => catalog.revision, () => void loadAttractions())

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

    <div v-if="regions.length" class="regions" role="tablist" aria-label="지역">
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
        {{ r.name }}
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

    <div class="list">
      <div class="list-head">
        <span class="count">{{ results.length }}곳</span>
        <TourApiAttribution v-if="results.length" />
      </div>
      <p v-if="searching" class="status">관광지를 찾고 있어요.</p>
      <p v-if="searchError" class="status error" role="alert">
        {{ searchError }}
        <button type="button" @click="loadAttractions">다시 시도</button>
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
      <div v-if="!searching && !searchError && results.length === 0" class="empty">
        <b>찾는 장소가 보이지 않나요?</b>
        <p>검색어나 필터를 바꿔 보세요.</p>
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
