import { computed, ref, watch, type Ref } from 'vue'
import { storeToRefs } from 'pinia'
import { ApiError } from '@/shared/api/client'
import { searchAttractions, type AttractionDto } from '@/domains/trip/api'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useAttractionCatalogStore } from '@/domains/place/stores/attractionCatalogStore'
import { toAttraction } from '@/domains/place/mappers'

/**
 * 탐색 목록. 지역이 정해지면 바로 첫 페이지를 부르고, `loadMore`로 다음 페이지를 이어 붙인다.
 * 전체 수는 받은 개수가 아니라 서버의 `totalElements`다.
 */
export function useAttractionSearch(regionId: Ref<string>, typeId: Ref<string>, keyword: Ref<string>) {
  const { regions, attractionTypes } = storeToRefs(useTripStore())
  const catalog = useAttractionCatalogStore()

  const items = ref<AttractionDto[]>([])
  /** 서버가 알려 준 전체 수. 아직 모르면 null */
  const totalElements = ref<number | null>(null)
  const totalPages = ref(0)
  const nextPage = ref(0)
  const searching = ref(false)
  const searchError = ref<string | null>(null)
  const loadingMore = ref(false)
  const loadMoreError = ref<string | null>(null)
  let sequence = 0
  let listedScope = ''

  // 상세·담기에서 404(비활성, D14)를 받은 관광지는 목록을 새로 받기 전에도 빼 둔다.
  const results = computed(() =>
    items.value
      .filter((dto) => !catalog.isUnavailable(dto.id))
      .map((dto) => toAttraction(dto, regions.value, attractionTypes.value)),
  )
  const total = computed(() =>
    totalElements.value === null
      ? null
      : Math.max(results.value.length, totalElements.value - (items.value.length - results.value.length)),
  )
  const hasMore = computed(() => totalElements.value !== null && nextPage.value < totalPages.value)

  function errorText(cause: unknown) {
    return cause instanceof ApiError && cause.status === 401
      ? '로그인이 만료됐어요. 다시 로그인한 뒤 검색해 주세요.'
      : '관광지 목록을 불러오지 못했어요.'
  }

  async function fetchPage(page: number, requestId: number) {
    const catalogRevision = catalog.revision
    const response = await searchAttractions({
      regionId: regionId.value,
      typeId: typeId.value || undefined,
      keyword: keyword.value.trim() || undefined,
      page,
    })
    catalog.rememberListed(response.items)
    if (requestId !== sequence) return null
    // 404 표시 뒤에 시작한 검색 결과만 '다시 제공됨'의 근거로 쓴다.
    if (catalogRevision === catalog.revision) catalog.syncWithResults(response.items.map((dto) => dto.id))
    return response
  }

  /** 현재 조건으로 첫 페이지부터 다시 부른다. */
  async function search() {
    const requestId = ++sequence
    loadingMore.value = false
    loadMoreError.value = null
    searchError.value = null
    totalElements.value = null
    // 지역·유형이 바뀌면 이전 목록은 맞지 않으므로 비운다. 검색어만 바뀌면 깜박이지 않게 맞는 것만 남겨 둔다.
    const scope = `${regionId.value}|${typeId.value}`
    const q = keyword.value.trim().toLowerCase()
    items.value = scope === listedScope ? items.value.filter((dto) => dto.name.toLowerCase().includes(q)) : []
    listedScope = scope
    if (!regionId.value) {
      searching.value = false
      return
    }
    searching.value = true
    try {
      const response = await fetchPage(0, requestId)
      if (!response) return
      items.value = response.items
      totalElements.value = response.totalElements
      totalPages.value = response.totalPages
      nextPage.value = 1
    } catch (cause) {
      if (requestId !== sequence) return
      items.value = []
      searchError.value = errorText(cause)
    } finally {
      if (requestId === sequence) searching.value = false
    }
  }

  /** 다음 페이지를 이어 붙인다. 실패하면 받은 목록은 그대로 두고 같은 페이지를 다시 부를 수 있다. */
  async function loadMore() {
    if (!hasMore.value || searching.value || loadingMore.value) return
    const requestId = sequence
    loadingMore.value = true
    loadMoreError.value = null
    try {
      const response = await fetchPage(nextPage.value, requestId)
      if (!response) return
      // 그 사이 관광지가 추가·비활성화되면 페이지 경계가 밀려 같은 항목이 다시 올 수 있다.
      const known = new Set(items.value.map((dto) => dto.id))
      items.value = [...items.value, ...response.items.filter((dto) => !known.has(dto.id))]
      totalElements.value = response.totalElements
      totalPages.value = response.totalPages
      nextPage.value += 1
    } catch (cause) {
      if (requestId === sequence) loadMoreError.value = errorText(cause)
    } finally {
      if (requestId === sequence) loadingMore.value = false
    }
  }

  // 첫 진입 때 지역이 이미 정해져 있어도 부르도록 immediate로 둔다. 비활성 관광지(D14) 404를 받으면 새로 부른다.
  watch([regionId, keyword, typeId, () => catalog.revision], () => void search(), { immediate: true })

  return { results, total, hasMore, searching, searchError, loadingMore, loadMoreError, search, loadMore }
}
