// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { deferred } from '@/test/chatApi'
import { click, overlay, server, setUpCostsPage, sheetText, text } from '@/test/costsPage'
import { button, json, settle } from '@/test/mountPage'
import { amountInput, sentTo, serverBudget } from '@/test/performanceApi'
import {
  attractionPlace,
  feeItem,
  feeNames,
  feeRows,
  openFees,
  placeFees,
  rowText,
  savePlaces,
  serveReplies,
  servePlaceFees,
  waitingItem,
} from '@/test/placeFeeApi'

setUpCostsPage()
beforeEach(servePlaceFees)

describe('예상 비용', () => {
  const costPath = 'PUT /trips/t-1/places/tp-1/budget'
  const openCost = async (label = '확인하고 정하기') => {
    await openFees()
    await click(feeRows()[0], label)
  }
  const save = () => click(overlay(), '예상 비용으로 저장')

  it('확인한 1명 금액에 인원을 곱해 바꾸고, 홈과 예산이 쓰는 값도 바꾼다', async () => {
    savePlaces([attractionPlace(1, { plannedCost: 500 })])
    await openCost()
    expect(sentTo(costPath)).toEqual([])
    overlay().querySelector('[aria-label="인원 늘리기"]').click()
    await settle()
    expect(sheetText()).toContain('500원 →에서 2,000원')
    await save()
    expect(sentTo(costPath)).toMatchObject([{ body: { plannedCost: 2_000 }, version: '"1"' }])
    expect(overlay().querySelector('[role="dialog"]')).toBeNull()
    expect(rowText(0)).toContain('예상 비용 2,000원')
    const { places, budget } = useTripStore().current
    expect([places[0].plannedCost, budget.places[0].plannedCost]).toEqual([2_000, 2_000])
    expect(server.feeCalls).toHaveLength(1)
  })

  it('무료는 확인하면 0원으로 저장한다', async () => {
    serveReplies([placeFees([feeItem(1, 0)])])
    await openCost()
    expect(sheetText()).toContain('미정 →에서 0원(무료)')
    await save()
    expect(sentTo(costPath)[0].body).toEqual({ plannedCost: 0 })
    expect(rowText(0)).toContain('예상 비용 0원(무료)')
  })

  it('모르는 요금은 비워 두고 직접 넣어야 저장할 수 있다', async () => {
    serveReplies([placeFees([feeItem(1, null)])])
    await openCost('직접 입력')
    expect(amountInput().value).toBe('')
    expect(button(overlay(), '예상 비용으로 저장').disabled).toBe(true)
    expect(sheetText()).toContain('공연 별로 상이함')
  })

  it('412면 새 전후 금액을 보여 주고 다시 확인받는다', async () => {
    await openCost()
    server.places = [attractionPlace(1, { plannedCost: 800 })]
    server.budget = serverBudget(server.places, { version: 5 })
    await save()
    expect(sentTo(costPath)).toHaveLength(1)
    expect(sheetText()).toContain('800원 →에서 1,000원')
    await save()
    expect(sentTo(costPath)[1].version).toBe('"5"')
    expect(rowText(0)).toContain('예상 비용 1,000원')
  })

  it('시트를 연 동안 이어 받아도 시트와 목록의 순서가 바뀌지 않는다', async () => {
    const slow = deferred()
    savePlaces([attractionPlace(1), attractionPlace(2)])
    serveReplies([placeFees([feeItem(1, 5_000), waitingItem(2)]), () => slow.promise])
    await openFees()
    await click(feeRows()[1], '직접 입력')
    slow.resolve(json(placeFees([feeItem(2, 1_000), feeItem(1, 5_000)])))
    await settle()
    expect(sheetText()).toContain('장소 2')
    expect(amountInput().value).toBe('')
    expect(feeNames()).toEqual(['장소 1', '장소 2'])
    overlay().querySelector('[aria-label="닫기"]').click()
    await settle()
    expect(feeNames()).toEqual(['장소 2', '장소 1'])
  })

  it('완료한 여행은 볼 수 있지만 비용을 바꾸지 못한다', async () => {
    useTripStore().workspaces[0].trip.status = 'COMPLETED'
    await openFees()
    expect(rowText(0)).toContain('1,000원부터')
    expect(rowText(0)).toContain('예상 비용 미정')
    expect(feeRows()[0].querySelector('button')).toBeNull()
    expect(text()).toContain('완료한 여행이라 보기만 할 수 있어요.')
  })

  it('저장하는 사이 완료되거나 빠졌으면 시트를 닫고 알린다', async () => {
    await openCost()
    server.places = []
    server.budget = serverBudget([], { version: 5 })
    serveReplies([placeFees([])])
    await save()
    await settle()
    expect(overlay().querySelector('[role="dialog"]')).toBeNull()
    expect(text()).toContain('그사이 이 장소가 여행에서 빠졌어요.')
    // 담은 장소가 달라졌으므로 목록도 다시 받는다.
    expect(server.feeCalls).toHaveLength(2)
    expect(feeRows()).toEqual([])
  })

  it('다른 기기에서 담은 장소는 여행을 다시 읽은 뒤 비용을 정한다', async () => {
    useTripStore().workspaces[0].places = []
    await openCost()
    expect(sheetText()).toContain('장소 1')
    expect(server.feeCalls).toHaveLength(1)
  })
})
