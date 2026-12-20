import { json } from '@/test/mountPage'

/** 계약(BE PR #36)의 챗봇 응답을 흉내 내는 테스트 자료. 테스트에서만 가져다 쓴다. */

/** @param {Record<string, unknown>} [over] */
export const chatStatus = (over = {}) => ({
  available: true,
  unavailableReason: null,
  weatherAvailable: true,
  maxMessageLength: 500,
  retentionDays: 30,
  usage: { dailyLimit: 30, remaining: 30, resetsAt: '2099-01-01T15:00:00Z' },
  quickQuestions: [
    { id: 'RAINY_DAY', text: '비 오면 어디 가면 좋아요?', requiresTrip: true },
    { id: 'HOW_TO', text: '예산은 어떻게 정해요?', requiresTrip: false },
  ],
  ...over,
})

/** @param {string} id @param {Record<string, unknown>} [over] */
export const chatConversation = (id, over = {}) => ({
  id,
  title: `대화 ${id}`,
  tripId: null,
  createdAt: '2026-12-21T01:00:00Z',
  lastMessageAt: '2026-12-21T01:00:00Z',
  expiresAt: '2027-01-20T01:00:00Z',
  ...over,
})

/** @param {string} id @param {Record<string, unknown>} [over] */
export const chatMessage = (id, over = {}) => ({
  id,
  question: `질문 ${id}`,
  answer: `답 ${id}`,
  places: [],
  notices: [],
  sources: [],
  createdAt: '2026-12-21T01:00:00Z',
  ...over,
})

/** @param {string} attractionId @param {Record<string, unknown>} [over] */
export const chatCard = (attractionId, over = {}) => ({
  attractionId,
  name: `장소 ${attractionId}`,
  typeId: '12',
  typeName: '관광지',
  regionId: '39',
  regionName: '제주특별자치도',
  address: '제주 어딘가',
  imageUrl: null,
  eventStartDate: null,
  eventEndDate: null,
  eventStatus: null,
  reason: '',
  ...over,
})

/** @param {string} conversationId @param {any} message @param {number} [remaining] */
export const chatAnswer = (conversationId, message, remaining = 29) =>
  json({
    conversation: chatConversation(conversationId),
    message,
    usage: { dailyLimit: 30, remaining, resetsAt: '2099-01-01T15:00:00Z' },
  })

/** @param {number} status @param {string} code @param {Record<string, string>} [headers] @param {object} [extra] */
export const problem = (status, code, headers, extra = {}) => json({ code, ...extra }, status, headers)

/** 나중에 원하는 때 끝내는 응답 */
export function deferred() {
  /** @type {(value: Response) => void} */
  let resolve = () => undefined
  const promise = new Promise((done) => (resolve = done))
  return { promise, resolve }
}

/** @param {string} id @param {Record<string, unknown>} [over] */
export const tripWorkspace = (id, over = {}) => ({
  trip: {
    id,
    name: `여행 ${id}`,
    regionId: '39',
    region: '제주특별자치도',
    startDate: '2026-12-24',
    endDate: '2026-12-26',
    budget: null,
    initialBudget: null,
    status: 'PLANNING',
    completedAt: null,
    version: 1,
    ...over,
  },
  places: [],
  removedPlaces: [],
  expenses: [],
  expensesError: null,
  pendingLocalExpenses: [],
  budget: null,
  budgetError: null,
})
