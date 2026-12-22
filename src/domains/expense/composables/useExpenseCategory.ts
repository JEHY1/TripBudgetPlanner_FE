import { ref } from 'vue'
import { useAttractionCatalogStore } from '@/domains/place/stores/attractionCatalogStore'
import { PLACE_TYPE_CATEGORY } from '../constants'
import type { CommonCostKey, ExpenseCategory } from '../types'
import { commonKeyOf } from './useExpenseRows'

/** 소비를 쓴 곳. 장소는 종류를 찾을 관광지 ID(없으면 null)와 공연인지만 알면 된다. */
export type CategoryTarget =
  | { kind: 'place'; attractionId: string | null; performanceId?: string | null }
  | { kind: 'common'; id: CommonCostKey }

/** 저장할 때 장소 종류를 기다리는 최대 시간 */
const LOOKUP_WAIT_MS = 2000

/**
 * 소비 유형과 기본값 규칙. 소비 기록과 영수증 확인 화면이 함께 쓴다.
 * - 직접 고른 유형(`chosen`)은 장소를 바꾸거나 지워도 그대로다. 수정하는 소비의 유형도 직접 고른 것으로 본다.
 * - 고르지 않았으면 장소 종류에 맞추고(공연은 입장료), 종류가 분명하지 않거나 알 수 없으면 `fallback`을 쓴다.
 * - 공통 비용은 유형으로 교통비·숙박비·기타를 구분해 저장하므로, 고른 항목과 어긋나는 유형만 그 항목에 맞춘다.
 */
export function useExpenseCategory(fallback: ExpenseCategory, initial: ExpenseCategory | null = null) {
  const catalog = useAttractionCatalogStore()
  const category = ref<ExpenseCategory>(initial ?? fallback)
  const chosen = ref<ExpenseCategory | null>(initial)
  let lookupId = 0
  let lookup: Promise<void> | null = null

  /** 진행 중인 종류 조회의 결과를 쓰지 않는다. */
  function cancelLookup() {
    lookupId++
    lookup = null
  }

  function lookUp(attractionId: string) {
    const id = ++lookupId
    lookup = catalog.typeCodeOf(attractionId).then((code) => {
      if (id !== lookupId) return
      lookup = null
      const matched = code ? PLACE_TYPE_CATEGORY[code] : undefined
      if (matched) category.value = matched
    })
  }

  /** 사용자가 유형을 직접 고른다. */
  function choose(next: ExpenseCategory) {
    cancelLookup()
    chosen.value = next
    category.value = next
  }

  /** 쓴 곳을 고르면 기본값을 맞춘다. */
  function followTarget(target: CategoryTarget) {
    cancelLookup()
    if (target.kind === 'common') {
      category.value = chosen.value && commonKeyOf({ category: chosen.value }) === target.id ? chosen.value : target.id
      return
    }
    // 공연은 관광지 종류가 없고, 쓰는 돈은 대개 입장료다.
    category.value = chosen.value ?? (target.performanceId ? 'admission' : fallback)
    if (!chosen.value && target.attractionId) lookUp(target.attractionId)
  }

  /**
   * 저장 본문을 만들기 전에 부른다. 종류 조회를 잠시 기다리고, 늦으면 지금 값으로 확정한다.
   * 이후에 값이 바뀌지 않으므로 같은 내용을 다시 보낼 때 멱등 키도 그대로다.
   */
  async function settle() {
    if (lookup) await Promise.race([lookup, new Promise((resolve) => setTimeout(resolve, LOOKUP_WAIT_MS))])
    cancelLookup()
  }

  /**
   * 보관한 값을 되돌린다. `chosen`이 없는 이전 형식은 직접 고른 것으로 본다.
   * 종류를 찾기 전에 보관했으면 `attractionId`로 다시 찾는다.
   */
  function restore(saved: ExpenseCategory, savedChosen: ExpenseCategory | null | undefined, attractionId: string | null) {
    cancelLookup()
    category.value = saved
    chosen.value = savedChosen === undefined ? saved : savedChosen
    if (!chosen.value && attractionId) lookUp(attractionId)
  }

  return { category, chosen, choose, followTarget, settle, restore }
}
