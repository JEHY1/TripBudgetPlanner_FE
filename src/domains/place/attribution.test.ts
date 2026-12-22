import { describe, expect, it } from 'vitest'
import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { TOURAPI_ATTRIBUTION } from './attribution'
import TourApiAttribution from './components/TourApiAttribution.vue'
import TripHeroCard from '@/pages/home/components/TripHeroCard.vue'
import SavedPlaceList from '@/pages/home/components/SavedPlaceList.vue'
import type { SavedPlaceView } from './composables/useSavedPlaces'
import placeThumbSource from './components/PlaceThumb.vue?raw'
import heroSource from '@/pages/home/components/TripHeroCard.vue?raw'
import targetOptionSource from '@/pages/record/components/TargetOptionItem.vue?raw'
import savedPlaceListSource from '@/pages/home/components/SavedPlaceList.vue?raw'
import exploreSource from '@/pages/explore/ExplorePage.vue?raw'
import detailSheetSource from './components/PlaceDetailSheet.vue?raw'

function render(component: Component, props: Record<string, unknown> = {}) {
  return renderToString(createSSRApp({ render: () => h(component, props) }))
}

const savedPlace: SavedPlaceView = {
  id: 'tp-1',
  attractionId: 'a-1',
  performanceId: null,
  name: '저장 당시 이름',
  address: '저장 당시 주소',
  imageUrl: 'https://tong.visitkorea.or.kr/a.jpg',
  plannedCost: null,
  visitedOn: null,
  sortOrder: 0,
  attraction: {
    id: 'a-1',
    regionId: null,
    region: null,
    typeId: null,
    type: null,
    name: '저장 당시 이름',
    description: null,
    image: 'https://tong.visitkorea.or.kr/a.jpg',
    address: '저장 당시 주소',
  },
  spent: 0,
  ratio: 0,
  over: false,
  visit: 'none' as const,
}

describe('관광정보 출처 표시(D15)', () => {
  it('고정 문구는 문서와 같다', () => {
    expect(TOURAPI_ATTRIBUTION).toBe('관광정보 출처: 한국관광공사(TourAPI)')
  })

  it('공용 컴포넌트가 출처 문구를 그린다', async () => {
    expect(await render(TourApiAttribution)).toContain(TOURAPI_ATTRIBUTION)
  })

  it('저장 장소 카드는 스냅샷 이름과 출처를 보여 준다', async () => {
    const html = await render(SavedPlaceList, { places: [savedPlace], completed: false, canMarkVisited: true })
    expect(html).toContain('저장 당시 이름')
    expect(html).toContain(TOURAPI_ATTRIBUTION)
  })

  it('저장 장소가 없으면 출처도 없다', async () => {
    const html = await render(SavedPlaceList, { places: [], completed: false, canMarkVisited: true })
    expect(html).not.toContain(TOURAPI_ATTRIBUTION)
  })

  it('대표 이미지(관광 이미지)가 있을 때만 홈 대표 카드에 출처를 보여 준다', async () => {
    const base = { dayChip: 'D-3', region: '서울', dates: '1.1 - 1.3', nights: '2박 3일' }
    expect(await render(TripHeroCard, { ...base, image: 'https://tong.visitkorea.or.kr/a.jpg' })).toContain(
      TOURAPI_ATTRIBUTION,
    )
    expect(await render(TripHeroCard, { ...base, image: null })).not.toContain(TOURAPI_ATTRIBUTION)
  })

  it('탐색 목록과 관광지 상세가 공용 출처 컴포넌트를 쓴다', () => {
    expect(exploreSource).toContain('<TourApiAttribution')
    expect(detailSheetSource).toContain('<TourApiAttribution')
  })
})

describe('관광 이미지 표시(D15)', () => {
  it('잘라내지 않고(contain) 비율을 유지한다', () => {
    for (const source of [placeThumbSource, heroSource, targetOptionSource]) {
      expect(source).toContain('object-fit: contain')
      expect(source).not.toContain('object-fit: cover')
    }
  })

  it('이미지 위에 그라데이션 덧씌우기나 방문 버튼을 올리지 않는다', () => {
    expect(heroSource).not.toContain('class="shade"')
    expect(placeThumbSource).not.toContain('linear-gradient')
    // 방문 버튼은 썸네일(.thumb) 밖 이름 줄에 있다.
    const thumbBlock = savedPlaceListSource.slice(
      savedPlaceListSource.indexOf('<div class="thumb">'),
      savedPlaceListSource.indexOf('<div class="info">'),
    )
    expect(thumbBlock).not.toContain('class="visit"')
  })
})
