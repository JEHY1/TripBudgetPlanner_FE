// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { useDraftStore } from '@/domains/auth/stores/draftStore'
import { PENDING_ADDITION_KEY } from '@/domains/transport/pendingAddition'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'
import { problem } from '@/test/chatApi'
import {
  addOnServer,
  addPath,
  click,
  enterAmount,
  leave,
  leg,
  open,
  overlay,
  pickTrain,
  root,
  server,
  sheetText,
  text,
  setUpCostsPage,
} from '@/test/costsPage'
import { button, json, settle } from '@/test/mountPage'
import { budgetSummary } from '@/test/transportApi'

setUpCostsPage()

describe('예산과 비교', () => {
  it.each([
    [{ unallocated: 50_000 }, '배정하지 않은 예산보다 4,400원 많아요.'],
    [{ unallocated: null }, '예산을 정하면 비교해 드려요.'],
    [{ unallocated: -10 }, '이미 예산보다 많이 배정했어요.'],
  ])('%o이면 안내하되 막지 않는다', async (over, message) => {
    server.budget = budgetSummary(over)
    await open()
    await pickTrain()
    expect(text()).toContain(message)
    expect(button(root(), '예산에 더하기').disabled).toBe(false)
  })

  it('넘지 않으면 아무것도 적지 않는다', async () => {
    await open()
    await pickTrain()
    expect(root().querySelector('.fit')).toBeNull()
  })
})

describe('예산에 더하기', () => {
  it('전후 금액을 보여 주고, 확인해야 한 번만 더하고, 스토어의 예산과 버전을 바꾼다', async () => {
    await open()
    await pickTrain()
    await click(root(), '예산에 더하기')
    expect(sheetText()).toContain('50,000원 →에서 104,400원')
    expect(server.sent).toHaveLength(0)
    const confirm = button(overlay(), '더하기')
    confirm.click()
    confirm.click()
    await settle()
    expect(server.sent).toEqual([
      { call: addPath, body: { items: [{ mode: 'TRAIN', source: 'STANDARD_FARE', amount: 54_400 }] }, key: expect.any(String), version: '"1"' },
    ])
    expect(useTripStore().current.budget.commonCosts[0].plannedCost).toBe(104_400)
    expect(useTripStore().trip.version).toBe(2)
    expect(useToast().message.value).toBe('교통비에 54,400원을 더했어요.')
    expect(root().querySelector('.bar')).toBeNull()
    expect(sessionStorage.getItem(PENDING_ADDITION_KEY)).toBeNull()
  })

  it('조회한 금액을 고치면 직접 입력으로 보낸다', async () => {
    await open()
    await pickTrain()
    await click(leg('가는 편'), '금액 고치기')
    await enterAmount('0')
    await click(root(), '예산에 더하기')
    await click(overlay(), '더하기')
    expect(server.sent[0].body.items).toEqual([{ mode: 'TRAIN', source: 'MANUAL', amount: 544_000 }])
  })

  it('교통비가 미정이면 미정에서 바뀐다고 보여 준다', async () => {
    server.budget = budgetSummary({ transport: null })
    await open()
    await pickTrain()
    await click(root(), '예산에 더하기')
    expect(sheetText()).toContain('미정 →에서 54,400원')
  })

  it('응답을 못 받으면 같은 키와 본문으로만 다시 보내고 두 번 더하지 않는다', async () => {
    let lost = true
    const done = new Map()
    server.routes[addPath] = ({ body, key }) => {
      const replayed = done.has(key)
      if (!replayed) done.set(key, addOnServer(body.items))
      if (lost) return problem(500, 'INTERNAL_ERROR')
      const { status, headers } = done.get(key)
      return done.get(key).clone().json().then((data) => json(data, status, { ...Object.fromEntries(headers), 'Idempotency-Replayed': 'true' }))
    }
    await open()
    await pickTrain()
    await click(root(), '예산에 더하기')
    await click(overlay(), '더하기')
    expect(text()).toContain('교통비 54,400원을 더한 결과를 확인하지 못했어요.')
    expect(root().querySelector('.bar').textContent).not.toContain('예산에 더하기')

    // 화면을 떠났다 돌아와도 이어서 확인한다.
    leave()
    await open()
    expect(text()).toContain('결과를 확인하지 못했어요.')
    // 그사이 다른 곳에서 예산이 또 바뀌었다.
    addOnServer([{ amount: 1_000 }])
    lost = false
    await click(root(), '다시 확인')
    expect(server.sent).toHaveLength(2)
    expect(server.sent[1]).toEqual(server.sent[0])
    expect(done.size).toBe(1)
    expect(useTripStore().current.budget.commonCosts[0].plannedCost).toBe(105_400)
    expect(root().querySelector('.bar')).toBeNull()
  })

  it('412면 새 전후 금액을 보여 주고, 다시 확인하면 새 키로 보낸다', async () => {
    const ok = server.routes[addPath]
    await open()
    await pickTrain()
    await click(root(), '예산에 더하기')
    server.routes[addPath] = () => {
      server.budget = budgetSummary({ transport: 80_000, version: 7 })
      return problem(412, 'VERSION_CONFLICT')
    }
    await click(overlay(), '더하기')
    expect(server.sent).toHaveLength(1)
    expect(sheetText()).toContain('그사이 여행이나 예산이 바뀌었어요.')
    expect(sheetText()).toContain('80,000원 →에서 134,400원')
    server.routes[addPath] = ok
    await click(overlay(), '더하기')
    expect(server.sent).toHaveLength(2)
    expect(server.sent[1].version).toBe('"7"')
    expect(server.sent[1].key).not.toBe(server.sent[0].key)
  })

  it('412 뒤 최신 예산을 못 읽으면 다시 읽을 때까지 더하지 못하게 한다', async () => {
    await open()
    await pickTrain()
    await click(root(), '예산에 더하기')
    const readBudget = server.routes['GET /trips/t-1/budget']
    server.routes[addPath] = () => problem(412, 'VERSION_CONFLICT')
    server.routes['GET /trips/t-1/budget'] = () => problem(500, 'INTERNAL_ERROR')
    await click(overlay(), '더하기')
    expect(sheetText()).toContain('최신 예산을 불러오지 못해')
    expect(button(overlay(), '더하기').disabled).toBe(true)
    server.routes['GET /trips/t-1/budget'] = readBudget
    await click(overlay(), '다시 시도')
    expect(button(overlay(), '더하기').disabled).toBe(false)
  })

  // 완료하면 여행 버전도 바뀌어 실제 서버는 412로 먼저 답한다.
  it.each([
    [409, 'TRIP_COMPLETED'],
    [412, 'VERSION_CONFLICT'],
  ])('더하는 사이 여행이 완료됐으면(%i) 시트를 닫고 알린다', async (status, code) => {
    await open()
    await pickTrain()
    await click(root(), '예산에 더하기')
    server.routes[addPath] = () => {
      server.trip.trip.status = 'COMPLETED'
      return problem(status, code)
    }
    await click(overlay(), '더하기')
    expect(overlay().querySelector('[role="dialog"]')).toBeNull()
    expect(text()).toContain('완료한 여행이라 보기만 할 수 있어요.')
    expect(useToast().message.value).toContain('완료한 여행에는 더할 수 없어요.')
  })

  it('완료한 여행은 비교만 할 수 있다', async () => {
    useTripStore().workspaces[0].trip.status = 'COMPLETED'
    await open()
    await pickTrain()
    expect(text()).toContain('54,400원')
    expect(text()).not.toContain('예산에 더하기')
  })

  it('로그인이 만료됐다가 돌아오면 고른 금액과 인원을 이어서 쓴다', async () => {
    await open()
    await pickTrain()
    root().querySelector('[aria-label="인원 늘리기"]').click()
    await settle()
    useDraftStore().capture('user-a', '/costs')
    leave()
    await open()
    expect(text()).toContain('가는 편 · 2명108,800원')
    await click(root(), '예산에 더하기')
    await click(overlay(), '더하기')
    expect(server.sent[0].body.items).toEqual([{ mode: 'TRAIN', source: 'STANDARD_FARE', amount: 108_800 }])
  })
})
