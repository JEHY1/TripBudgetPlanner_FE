// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import PlaceDetailSheet from './PlaceDetailSheet.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useAttractionCatalogStore } from '../stores/attractionCatalogStore'
import { setAccessToken } from '@/shared/api/client'
import { createTestRouter, json, mountPages, settle, usePinia } from '@/test/mountPage'

const spot = (id, name, description = null) => ({
  id, externalContentId: id, name, description, regionId: '17', typeId: null, address: `${name} 주소`, imageUrl: `https://img.test/${id}.jpg`,
})

let page
let pending
const shown = () => page.overlay.textContent ?? ''

/** 상세 응답을 직접 끝낼 수 있게 붙잡아 둔다. */
function holdDetail() {
  pending = new Map()
  vi.stubGlobal('fetch', (url) => new Promise((resolve) => pending.set(String(url).split('/').pop(), resolve)))
}

async function open(id) {
  const trips = useTripStore()
  trips.setOwner('user-a')
  trips.workspaces = [{ trip: { id: 't-1', status: 'PLANNING', startDate: '2026-12-20', endDate: '2026-12-22', version: 1 }, places: [], removedPlaces: [], expenses: [], expensesError: null, budget: null }]
  trips.currentId = 't-1'
  const router = createTestRouter({ explore: { props: ['id'], render() { return h(PlaceDetailSheet, { attractionId: this.$route.query.id }) } } })
  page = await mountPages(router, `/explore?id=${id}`)
  return router
}

beforeEach(() => {
  usePinia()
  setAccessToken('token')
  holdDetail()
})
afterEach(() => {
  page?.unmount()
  setAccessToken(null)
  vi.unstubAllGlobals()
})

describe('목록에서 받은 관광지 상세', () => {
  it('응답을 기다리지 않고 목록의 이름, 주소, 사진과 담기 버튼을 바로 보여 준 뒤 응답으로 바꾼다', async () => {
    useAttractionCatalogStore().rememberListed([spot('a-1', '성산일출봉')])
    await open('a-1')
    expect(shown()).toContain('성산일출봉 주소')
    expect(shown()).not.toContain('불러오는 중')
    expect(page.overlay.querySelector('.photo img')?.getAttribute('src')).toBe('https://img.test/a-1.jpg')
    expect(shown()).toContain('내 여행에 담기')
    pending.get('a-1')(json(spot('a-1', '성산일출봉', '새벽 해돋이 명소')))
    await settle()
    expect(shown()).toContain('새벽 해돋이 명소')
  })

  it('목록에 없으면 이전처럼 불러오는 중을 보여 준다', async () => {
    await open('a-9')
    expect(shown()).toContain('장소 정보를 불러오는 중이에요.')
  })

  it('다른 장소로 바뀐 뒤 늦게 온 이전 응답은 무시하고, 이전 장소를 잠깐도 보여 주지 않는다', async () => {
    useAttractionCatalogStore().rememberListed([spot('a-1', '성산일출봉'), spot('a-2', '만장굴')])
    const router = await open('a-1')
    await router.push('/explore?id=a-2')
    await settle()
    expect(shown()).toContain('만장굴')
    expect(shown()).not.toContain('성산일출봉')
    pending.get('a-1')(json(spot('a-1', '성산일출봉')))
    await settle()
    expect(shown()).not.toContain('성산일출봉')
    await router.push('/explore?id=a-9')
    await settle()
    expect(shown()).not.toContain('만장굴')
    expect(shown()).toContain('장소 정보를 불러오는 중이에요.')
  })

  it('상세를 못 받으면 목록의 정보를 남기고 알린다. 404면 비활성으로 바꾼다', async () => {
    const catalog = useAttractionCatalogStore()
    catalog.rememberListed([spot('a-1', '성산일출봉'), spot('a-2', '만장굴')])
    const router = await open('a-1')
    pending.get('a-1')(json({ code: 'INTERNAL' }, 500))
    await settle()
    expect(shown()).toContain('성산일출봉 주소')
    expect(page.overlay.querySelector('[role="alert"]')?.textContent).toContain('최신 장소 정보를 확인하지 못했어요')
    await router.push('/explore?id=a-2')
    await settle()
    pending.get('a-2')(json({ code: 'RESOURCE_NOT_FOUND' }, 404))
    await settle()
    expect(catalog.isUnavailable('a-2')).toBe(true)
    expect(catalog.listedAttraction('a-2')).toBeUndefined()
    expect(shown()).not.toContain('만장굴 주소')
    expect(shown()).toContain('더 이상 제공되지 않는 관광지')
  })
})
