import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getAttraction, type AttractionDto } from '@/domains/trip/api'
import { useTripStore } from '@/domains/trip/stores/tripStore'

/**
 * 관광지 카탈로그 상태(D14). 상세·담기에서 404를 받은 관광지를 기억하고,
 * 탐색 목록이 `revision` 변화를 보고 검색 결과를 새로 불러오게 한다.
 */
export const useAttractionCatalogStore = defineStore('attractionCatalog', () => {
  const unavailableIds = ref<ReadonlySet<string>>(new Set())
  const revision = ref(0)

  /** 탐색 목록에서 받은 관광지. 상세 시트가 응답을 기다리지 않고 먼저 그린다(반응형 아님). */
  const listed = new Map<string, AttractionDto>()

  /** 목록 응답을 기억한다. 상세 응답은 목록과 같은 모양(`Attraction`)이다. */
  function rememberListed(items: readonly AttractionDto[]) {
    for (const item of items) listed.set(item.id, item)
  }

  /** 목록에서 받은 관광지. 없거나 비활성(404)으로 표시됐으면 undefined */
  function listedAttraction(attractionId: string): AttractionDto | undefined {
    return unavailableIds.value.has(attractionId) ? undefined : listed.get(attractionId)
  }

  function markUnavailable(attractionId: string) {
    listed.delete(attractionId)
    unavailableIds.value = new Set([...unavailableIds.value, attractionId])
    revision.value += 1
  }

  function isUnavailable(attractionId: string) {
    return unavailableIds.value.has(attractionId)
  }

  /** 새 검색 결과에 다시 나온 관광지는 다시 활성화된 것으로 본다. */
  function syncWithResults(attractionIds: readonly string[]) {
    if (!unavailableIds.value.size) return
    const listed = new Set(attractionIds)
    const next = [...unavailableIds.value].filter((id) => !listed.has(id))
    if (next.length !== unavailableIds.value.size) unavailableIds.value = new Set(next)
  }

  const typeCodes = new Map<string, string | null>()

  /**
   * 관광지의 종류 코드(`AttractionType.code`). 담은 장소 응답에는 종류가 없어 관광지 상세에서 찾는다.
   * 종류가 없거나, 사라진 관광지(D14)이거나, 조회에 실패하면 null이다. 실패는 기억하지 않는다.
   */
  async function typeCodeOf(attractionId: string): Promise<string | null> {
    const known = typeCodes.get(attractionId)
    if (known !== undefined) return known
    try {
      const [attraction, types] = await Promise.all([getAttraction(attractionId), useTripStore().loadAttractionTypes()])
      const code = types.find((type) => type.id === attraction.typeId)?.code ?? null
      typeCodes.set(attractionId, code)
      return code
    } catch {
      return null
    }
  }

  return { unavailableIds, revision, rememberListed, listedAttraction, markUnavailable, isUnavailable, syncWithResults, typeCodeOf }
})
