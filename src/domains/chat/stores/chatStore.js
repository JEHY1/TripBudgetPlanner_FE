import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError } from '@/shared/api/client'
import { isUncertainResult, newIdempotencyKey } from '@/shared/api/idempotency'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import {
  ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE,
  ATTRACTION_UNAVAILABLE_MESSAGE,
  classifyAddPlaceNotFound,
  placeErrorText,
} from '@/domains/place/unavailable'
import {
  deleteAllChatConversations,
  deleteChatConversation,
  getChatStatus,
  listChatConversations,
  listChatMessages,
  sendChatMessage,
} from '../api'
import { chatLoadErrorText, missingTarget, questionErrorText, questionOutcome } from '../errors'
import {
  clearPendingQuestion,
  keepPendingQuestionOnlyFor,
  readPendingQuestion,
  writePendingQuestion,
} from '../pendingQuestion'

/** 결과를 모르는 실패 뒤 같은 키로 자동으로 다시 보내는 간격(ms). 다 쓰면 사용자가 눌러야 다시 보낸다. */
export const RESEND_DELAYS_MS = [2000, 5000]
/** 서버가 아직 처리 중일 때 `Retry-After`를 지키며 다시 묻는 시간의 합 */
export const IN_PROGRESS_LIMIT_MS = 90_000
/** 이보다 오래된 질문은 화면을 열어도 저절로 다시 보내지 않는다. */
export const AUTO_RESUME_LIMIT_MS = 10 * 60_000

const TRIP_GONE_MESSAGE = '고른 여행이 지워졌어요. 담을 여행을 다시 골라 주세요.'

/** @param {string} userId */
const guideKey = (userId) => `enjoytrip:chat-guide:v1:${encodeURIComponent(userId)}`

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {unknown} error */
const isNotFound = (error) => error instanceof ApiError && error.status === 404

/**
 * 화면에 열린 대화. `draftId`는 아직 서버에 없는 새 대화를 서로 구분한다.
 * @param {any} conversation
 * @param {number} draftId
 */
function createThread(conversation, draftId) {
  return {
    conversation,
    draftId,
    /** 시간순 질문·답 */
    messages: /** @type {any[]} */ ([]),
    nextCursor: /** @type {string | null} */ (null),
    loading: false,
    loadingOlder: false,
    error: /** @type {string | null} */ (null),
    olderError: /** @type {string | null} */ (null),
    /** 지워졌거나 보관 기간이 지난 대화 */
    gone: false,
  }
}

/**
 * `older` 뒤에 `newer`를 잇는다. 이미 있는 것은 빼므로 겹쳐 받아도 한 번만 남는다.
 * @param {any[]} older
 * @param {any[]} newer
 */
function joinById(older, newer) {
  const known = new Set(older.map((item) => item.id))
  return [...older, ...newer.filter((item) => !known.has(item.id))]
}

/**
 * 끝나지 않았거나 실패한 질문. 서버도 한 사람의 질문을 한 번에 하나만 받는다.
 * - `uncertain`: 앞선 전송을 서버가 처리했을 수 있다. 참인 동안은 키와 본문을 바꾸지 않는다
 * - `retryBlocked`: 혼잡해서 잠시 다시 보낼 수 없다
 * - `deleted`: 답하는 동안 대화를 지워서 끝났다. 사용자가 한 일이므로 오류처럼 보이지 않게 한다
 * @typedef {{
 *   runId: number, key: string, body: import('../pendingQuestion').QuestionBody, sentAt: number, draftId: number,
 *   phase: 'waiting' | 'failed', resending: boolean, uncertain: boolean, errorText: string | null,
 *   retryBlocked: boolean, deleted: boolean,
 * }} PendingQuestion
 */

/** 여행 도우미 챗봇(계약 D42). 화면을 떠나도 기다리던 질문이 이어지도록 상태를 여기에 둔다. */
export const useChatStore = defineStore('chat', () => {
  const tripStore = useTripStore()
  const { savedIds } = useSavedPlaces()

  let ownerId = /** @type {string | null} */ (null)
  /** 세션이 끝나면 이 사용자의 요청을 모두 끊는다. 끊긴 요청은 토큰 갱신 뒤에도 다시 보내지 않는다. */
  let session = new AbortController()
  let lastDraftId = 0
  let lastRunId = 0

  /* ---------- 사용 가능 여부와 남은 횟수 ---------- */

  const status = ref(/** @type {any} */ (null))
  /** `unsupported`는 백엔드에 아직 챗봇이 없는 경우다. */
  const statusState = ref(/** @type {'loading' | 'ready' | 'error' | 'unsupported'} */ ('loading'))
  let statusRequest = 0

  async function loadStatus() {
    const { signal } = session
    const request = ++statusRequest
    if (statusState.value !== 'ready') statusState.value = 'loading'
    try {
      const loaded = await getChatStatus(signal)
      if (signal.aborted || request !== statusRequest) return
      status.value = loaded
      statusState.value = 'ready'
    } catch (error) {
      if (signal.aborted || request !== statusRequest) return
      statusState.value = isNotFound(error) ? 'unsupported' : 'error'
    }
  }

  /**
   * 답과 함께 온 남은 횟수를 반영한다. 먼저 보낸 상태 요청이 늦게 와서 덮지 못하게 버린다.
   * @param {any} usage
   */
  function applyUsage(usage) {
    if (!status.value || !Number.isInteger(usage?.remaining)) {
      void loadStatus()
      return
    }
    statusRequest++
    statusState.value = 'ready'
    status.value = { ...status.value, usage }
  }

  /* ---------- 기준 여행 ---------- */

  /** 사용자가 "여행 없이"를 골랐는지 */
  const withoutTrip = ref(false)
  const selectedTrip = computed(() => (withoutTrip.value || !tripStore.trip.id ? null : tripStore.trip))

  /**
   * 질문과 담기의 기준 여행을 바꾼다. null이면 여행 없이 묻는다.
   * @param {string | null} tripId
   */
  async function chooseTrip(tripId) {
    if (tripId !== null && tripId !== tripStore.currentId) {
      try {
        await tripStore.selectTrip(tripId)
      } catch (error) {
        // 다른 곳에서 지운 여행이면 목록에서도 뺀다.
        if (isNotFound(error)) await tripStore.refreshTripList().catch(() => undefined)
        throw error
      }
    }
    withoutTrip.value = tripId === null
  }

  /* ---------- 열린 대화 ---------- */

  const thread = ref(createThread(null, 0))

  function newConversation() {
    thread.value = createThread(null, ++lastDraftId)
  }

  /**
   * 대화를 열고 최근 질문·답을 불러온다.
   * @param {any} conversation
   */
  async function openConversation(conversation) {
    if (thread.value.conversation?.id === conversation.id && !thread.value.error) return
    thread.value = createThread(conversation, 0)
    await loadMessages()
  }

  async function loadMessages() {
    const { signal } = session
    const target = thread.value
    if (!target.conversation || target.loading) return
    target.loading = true
    target.error = null
    try {
      const page = await listChatMessages(target.conversation.id, null, signal)
      if (signal.aborted) return
      // 불러오는 사이 도착한 답은 뒤에 남긴다.
      target.messages = joinById([...page.items].reverse(), target.messages)
      target.nextCursor = page.nextCursor
    } catch (error) {
      if (signal.aborted) return
      if (isNotFound(error)) {
        target.gone = true
        dropConversation(target.conversation.id)
      } else target.error = chatLoadErrorText(error, '대화를 불러오지 못했어요.')
    } finally {
      target.loading = false
    }
  }

  /** 더 오래된 질문·답을 앞에 붙인다. */
  async function loadOlderMessages() {
    const { signal } = session
    const target = thread.value
    if (!target.conversation || !target.nextCursor || target.loadingOlder) return
    target.loadingOlder = true
    target.olderError = null
    try {
      const page = await listChatMessages(target.conversation.id, target.nextCursor, signal)
      if (signal.aborted) return
      target.messages = joinById([...page.items].reverse(), target.messages)
      target.nextCursor = page.nextCursor
    } catch (error) {
      if (!signal.aborted) target.olderError = chatLoadErrorText(error, '이전 대화를 더 불러오지 못했어요.')
    } finally {
      target.loadingOlder = false
    }
  }

  /* ---------- 지난 대화 목록 ---------- */

  const conversations = ref(/** @type {any[]} */ ([]))
  const conversationsCursor = ref(/** @type {string | null} */ (null))
  const conversationsLoading = ref(false)
  const conversationsLoaded = ref(false)
  const conversationsError = ref(/** @type {string | null} */ (null))
  let listRequest = 0

  /** @param {boolean} more 다음 페이지를 이어 붙일지 */
  async function loadConversations(more = false) {
    if (more && (!conversationsCursor.value || conversationsLoading.value)) return
    const { signal } = session
    const request = ++listRequest
    conversationsLoading.value = true
    conversationsError.value = null
    try {
      const page = await listChatConversations(more ? conversationsCursor.value : null, signal)
      if (signal.aborted || request !== listRequest) return
      conversations.value = more ? joinById(conversations.value, page.items) : page.items
      conversationsCursor.value = page.nextCursor
      conversationsLoaded.value = true
    } catch (error) {
      if (signal.aborted || request !== listRequest) return
      conversationsError.value = chatLoadErrorText(error, '지난 대화를 불러오지 못했어요.')
    } finally {
      if (request === listRequest) conversationsLoading.value = false
    }
  }

  /** 목록이 바뀌었을 때 부른다. 바뀌기 전에 보낸 목록 요청이 옛 내용을 되살리지 않게 다시 받는다. */
  function replaceStaleList() {
    if (conversationsLoading.value) void loadConversations()
  }

  /** @param {string} id */
  function dropConversation(id) {
    conversations.value = conversations.value.filter((item) => item.id !== id)
    replaceStaleList()
  }

  /**
   * 대화 하나를 지운다. 이미 없는 대화면 지운 것으로 본다.
   * @param {string} id
   */
  async function removeConversation(id) {
    const { signal } = session
    const asked = pending.value?.body.conversationId === id ? pending.value.key : null
    try {
      await deleteChatConversation(id, signal)
    } catch (error) {
      if (signal.aborted || !isNotFound(error)) throw error
    }
    if (signal.aborted) return
    // 질문의 404가 먼저 와서 새 대화로 옮겨졌어도 같은 질문이면 끝낸다.
    if (asked && pending.value?.key === asked) endQuestion()
    if (thread.value.conversation?.id === id) newConversation()
    dropConversation(id)
  }

  /** 모든 대화를 지운다. 서버는 아직 대화가 없는 첫 질문의 답도 저장하지 않으므로 끝나지 않은 질문도 끝낸다. */
  async function removeAllConversations() {
    const { signal } = session
    await deleteAllChatConversations(signal)
    if (signal.aborted) return
    endQuestion()
    if (thread.value.conversation) newConversation()
    conversations.value = []
    conversationsCursor.value = null
    replaceStaleList()
  }

  /* ---------- 질문과 답 ---------- */

  const pending = ref(/** @type {PendingQuestion | null} */ (null))
  const waiting = computed(() => pending.value?.phase === 'waiting')
  /** 마지막으로 도착한 답. 화면이 낭독과 스크롤에 쓴다. */
  const lastAnswer = ref(/** @type {{ message: any, here: boolean } | null} */ (null))
  /** 끝나지 않은 질문이 지금 열린 대화의 것인지 */
  const pendingHere = computed(() => !!pending.value && belongsHere(pending.value))

  /** @param {PendingQuestion} question */
  function belongsHere({ body, draftId }) {
    const { conversation } = thread.value
    if (body.conversationId) return conversation?.id === body.conversationId
    return !conversation && thread.value.draftId === draftId
  }

  /**
   * 지금 열린 대화에 질문을 보낸다. 답을 기다리는 중이면 보내지 않는다.
   * @param {string} message
   * @returns {boolean} 보냈는지
   */
  function ask(message) {
    if (!ownerId || waiting.value || !message.trim() || thread.value.gone) return false
    startQuestion(
      {
        conversationId: thread.value.conversation?.id ?? null,
        tripId: selectedTrip.value?.id ?? null,
        message,
      },
      thread.value.draftId,
    )
    return true
  }

  /**
   * 새 키로 질문 하나를 시작한다.
   * @param {import('../pendingQuestion').QuestionBody} body
   * @param {number} draftId
   */
  function startQuestion(body, draftId) {
    pending.value = {
      runId: 0,
      key: newIdempotencyKey(),
      body: Object.freeze({ ...body }),
      sentAt: Date.now(),
      draftId,
      phase: 'waiting',
      resending: false,
      uncertain: false,
      errorText: null,
      retryBlocked: false,
      deleted: false,
    }
    void runQuestion()
  }

  function endQuestion() {
    pending.value = null
    clearPendingQuestion()
  }

  /**
   * 질문을 보내고 답이 확정될 때까지 정해진 만큼만 다시 보낸다. 키와 본문은 바꾸지 않는다.
   * @param {boolean} resending 이미 보낸 적이 있는 질문인지
   */
  async function runQuestion(resending = false) {
    const question = pending.value
    if (!question || !ownerId) return
    const { signal } = session
    const runId = ++lastRunId
    Object.assign(question, { runId, resending, phase: 'waiting', errorText: null })
    const { key, body, sentAt } = question
    writePendingQuestion({ userId: ownerId, key, body, sentAt })
    /** 그 사이 로그아웃, 삭제, 새 질문으로 끝난 전송이면 결과를 버린다. */
    const isCurrent = () => !signal.aborted && pending.value?.runId === runId

    let resends = 0
    let waited = 0
    for (;;) {
      try {
        const result = await sendChatMessage(body, key, signal)
        if (isCurrent()) receiveAnswer(question, result)
        return
      } catch (error) {
        if (!isCurrent()) return
        const outcome = questionOutcome(error)
        let delay = /** @type {number | null} */ (null)
        if (outcome === 'running') {
          question.uncertain = true
          const next = ((error instanceof ApiError && error.retryAfterSeconds) || 3) * 1000
          waited += next
          if (waited <= IN_PROGRESS_LIMIT_MS) delay = next
        } else if (outcome === 'unknown') {
          question.uncertain = true
          question.resending = true
          delay = RESEND_DELAYS_MS[resends++] ?? null
        }
        if (delay === null) {
          failQuestion(question, error, outcome)
          return
        }
        await sleep(delay)
        if (!isCurrent()) return
      }
    }
  }

  /**
   * @param {PendingQuestion} question
   * @param {any} result
   */
  function receiveAnswer(question, { conversation, message, usage }) {
    const asked = question.body.conversationId
    const here = belongsHere(question) && (!asked || asked === conversation.id)
    endQuestion()
    if (here) {
      thread.value.conversation = conversation
      thread.value.messages = joinById(thread.value.messages, [message])
    }
    if (conversationsLoaded.value) {
      conversations.value = [conversation, ...conversations.value.filter((item) => item.id !== conversation.id)]
    }
    replaceStaleList()
    applyUsage(usage)
    lastAnswer.value = { message, here }
  }

  /**
   * @param {PendingQuestion} question
   * @param {unknown} error
   * @param {import('../errors').QuestionOutcome} outcome
   */
  function failQuestion(question, error, outcome) {
    Object.assign(question, { phase: 'failed', resending: false, errorText: questionErrorText(error) })
    // 앞선 전송이 처리됐을 수 있으면 거절돼도 같은 키를 남겨, 그 답을 다시 받을 수 있게 한다.
    if (outcome === 'finished') question.uncertain = false
    if (!question.uncertain) clearPendingQuestion()

    if (error instanceof ApiError && error.code === 'CHAT_BUSY') {
      question.retryBlocked = true
      setTimeout(() => (question.retryBlocked = false), (error.retryAfterSeconds ?? 3) * 1000)
    }
    // 늦은 실패도 횟수에 들어가고, 꺼졌을 수도 있으므로 상태를 다시 읽는다.
    void loadStatus()
    const missing = missingTarget(error)
    if (missing === 'conversation') {
      question.deleted = true
      moveToNewConversation(question)
    } else if (missing === 'trip') leaveMissingTrip(question.body.tripId)
    else if (missing === 'unknown') {
      if (question.body.tripId) void tripStore.refreshTripList().catch(() => undefined)
      void checkConversation(question)
    }
  }

  /**
   * 없어진 대화의 질문을 새 대화로 옮긴다. 첫 질문이면 옮길 것이 없다.
   * @param {PendingQuestion} question
   */
  function moveToNewConversation(question) {
    const id = question.body.conversationId
    if (!id) return
    const wasOpen = thread.value.conversation?.id === id
    if (wasOpen) newConversation()
    if (pending.value?.runId === question.runId && question.phase === 'failed') {
      question.body = Object.freeze({ ...question.body, conversationId: null })
      question.draftId = wasOpen ? thread.value.draftId : ++lastDraftId
    }
    dropConversation(id)
  }

  /**
   * 서버가 무엇이 없는지 알려 주지 않은 404면, 대화가 남아 있는지 직접 확인한다.
   * @param {PendingQuestion} question
   */
  async function checkConversation(question) {
    const { signal } = session
    const id = question.body.conversationId
    if (!id) return
    try {
      await listChatMessages(id, null, signal)
    } catch (error) {
      if (!signal.aborted && isNotFound(error)) moveToNewConversation(question)
    }
  }

  /**
   * 지워진 여행을 기준에서 뺀다. 목록을 새로 받으면 앱이 다른 여행을 고르므로, 그 여행으로 묻거나 담지 않게
   * 사용자가 다시 고를 때까지 "여행 없이"로 둔다.
   * @param {string | null} tripId
   */
  function leaveMissingTrip(tripId) {
    if (!withoutTrip.value && tripStore.currentId === tripId) withoutTrip.value = true
    void tripStore.refreshTripList().catch(() => undefined)
  }

  /**
   * 실패한 질문을 다시 보낸다. 앞선 전송의 결과를 모르면 같은 키와 처음 본문으로,
   * 결과가 확정됐으면 새 키와 지금 고른 여행으로 묻는다.
   */
  function retryQuestion() {
    const question = pending.value
    if (!question || question.phase !== 'failed' || question.retryBlocked) return
    if (question.uncertain) void runQuestion(true)
    else startQuestion({ ...question.body, tripId: selectedTrip.value?.id ?? null }, question.draftId)
  }

  /**
   * 실패한 질문을 버린다.
   * @returns {string} 고쳐 쓸 수 있게 돌려주는 질문
   */
  function discardQuestion() {
    const question = pending.value
    if (question?.phase !== 'failed') return ''
    endQuestion()
    return question.body.message
  }

  /** 끝나지 않은 질문이 있는 대화로 간다. */
  async function openPendingQuestion() {
    const question = pending.value
    if (!question || belongsHere(question)) return
    const { conversationId } = question.body
    if (conversationId) {
      await openConversation(conversations.value.find((item) => item.id === conversationId) ?? { id: conversationId })
    } else thread.value = createThread(null, question.draftId)
  }

  /* ---------- 추천 장소 담기 ---------- */

  /** `여행 id:관광지 id`별 담기 상태. 결과를 모르는 실패는 키를 남겨 같은 키로 다시 보낸다. */
  const saves = ref(/** @type {Record<string, { key: string | null, saving: boolean, error: string | null }>} */ ({}))

  /** @param {string} attractionId */
  const saveId = (attractionId) => `${selectedTrip.value?.id ?? ''}:${attractionId}`

  /**
   * 카드에 보여 줄 담기 상태. 이미 담겼는지는 여행의 장소 목록으로 판단한다.
   * @param {string} attractionId
   * @returns {{ state: 'ready' | 'saving' | 'saved' | 'completed', error: string | null }}
   */
  function placeState(attractionId) {
    const trip = selectedTrip.value
    if (!trip) return { state: 'ready', error: saves.value[saveId(attractionId)]?.error ?? null }
    if (savedIds.value.has(attractionId)) return { state: 'saved', error: null }
    const save = saves.value[saveId(attractionId)]
    if (save?.saving) return { state: 'saving', error: null }
    return isTripCompleted(trip) ? { state: 'completed', error: null } : { state: 'ready', error: save?.error ?? null }
  }

  /**
   * 추천 장소를 기준 여행에 담는다. 담는 중이거나 이미 담겼으면 다시 보내지 않는다.
   * @param {string} attractionId
   * @returns {Promise<boolean>} 이번에 담았는지
   */
  async function savePlace(attractionId) {
    const trip = selectedTrip.value
    if (!trip || placeState(attractionId).state !== 'ready') return false
    const { signal } = session
    const tripId = trip.id
    const id = saveId(attractionId)
    const key = saves.value[id]?.key ?? newIdempotencyKey()
    saves.value[id] = { key, saving: true, error: null }
    try {
      await tripStore.addPlace(attractionId, key)
      if (signal.aborted) return false
      delete saves.value[id]
      return true
    } catch (error) {
      if (signal.aborted) return false
      // 담기는 됐고 이어진 새로고침만 실패한 경우
      if (tripStore.currentId === tripId && savedIds.value.has(attractionId)) {
        delete saves.value[id]
        return true
      }
      const tripStillListed = tripStore.trips.some((item) => item.id === tripId)
      const cause = classifyAddPlaceNotFound(error, {
        tripListRefreshed: !tripStore.isTripListUnverifiedAfter(error),
        tripStillListed,
      })
      let text = placeErrorText(error, '장소를 담지 못했어요. 다시 시도해 주세요.')
      if (cause === 'attraction-gone') text = ATTRACTION_UNAVAILABLE_MESSAGE
      else if (cause === 'unknown') text = ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE
      if (isNotFound(error) && !tripStillListed) {
        // 앱이 다른 여행을 골랐어도 그 여행에 담지 않게, 사용자가 다시 고르게 한다.
        delete saves.value[id]
        withoutTrip.value = true
        saves.value[saveId(attractionId)] = { key: null, saving: false, error: TRIP_GONE_MESSAGE }
        return false
      }
      // 확정된 거절만 다음에 새 키로 시작한다.
      const decided = error instanceof ApiError && error.status < 500 && !isUncertainResult(error)
      saves.value[id] = { key: decided ? null : key, saving: false, error: text }
      return false
    }
  }

  /* ---------- 처음 안내 ---------- */

  let guideSeen = false

  function isGuideSeen() {
    if (!ownerId || guideSeen) return true
    try {
      return localStorage.getItem(guideKey(ownerId)) !== null
    } catch {
      return false
    }
  }

  function markGuideSeen() {
    guideSeen = true
    if (!ownerId) return
    try {
      localStorage.setItem(guideKey(ownerId), '1')
    } catch {
      // 저장하지 못하면 앱을 다시 열 때 안내를 한 번 더 보여 준다.
    }
  }

  /* ---------- 사용자 전환 ---------- */

  /**
   * 챗봇 화면에 들어올 때 부른다. 새로고침 전에 기다리던 질문이 있으면 이어 간다.
   * @param {string} userId
   */
  function enter(userId) {
    if (ownerId !== userId) {
      reset()
      ownerId = userId
      const stored = readPendingQuestion(userId)
      if (stored) resumeQuestion(stored)
    }
    void loadStatus()
  }

  /** @param {import('../pendingQuestion').StoredQuestion} stored */
  function resumeQuestion({ key, body, sentAt }) {
    pending.value = {
      runId: 0,
      key,
      body: Object.freeze(body),
      sentAt,
      draftId: thread.value.draftId,
      phase: 'failed',
      resending: false,
      uncertain: true,
      errorText: '답을 받지 못한 질문이 있어요. 다시 시도하면 같은 질문의 답을 이어서 확인해요.',
      retryBlocked: false,
      deleted: false,
    }
    void openPendingQuestion()
    if (Date.now() - sentAt <= AUTO_RESUME_LIMIT_MS) void runQuestion(true)
  }

  /**
   * 메모리의 대화를 모두 비우고 진행 중인 요청을 끊는다. 세션 만료 뒤 같은 사용자가 돌아오면
   * 이어 갈 수 있게 sessionStorage의 질문은 남긴다(지우기는 `forgetQuestion`).
   */
  function reset() {
    session.abort()
    session = new AbortController()
    ownerId = null
    guideSeen = false
    statusRequest++
    status.value = null
    statusState.value = 'loading'
    withoutTrip.value = false
    pending.value = null
    lastAnswer.value = null
    saves.value = {}
    listRequest++
    conversations.value = []
    conversationsCursor.value = null
    conversationsLoading.value = false
    conversationsLoaded.value = false
    conversationsError.value = null
    newConversation()
  }

  /**
   * 탈퇴한 사용자가 이 기기에 남긴 것을 지운다.
   * @param {string} userId
   */
  function forgetLocalData(userId) {
    if (ownerId === userId) reset()
    if (readPendingQuestion(userId)) clearPendingQuestion()
    try {
      localStorage.removeItem(guideKey(userId))
    } catch {
      // 저장소를 못 쓰는 환경이면 남은 것도 없다.
    }
  }

  return {
    status,
    statusState,
    loadStatus,
    selectedTrip,
    chooseTrip,
    thread,
    newConversation,
    openConversation,
    loadMessages,
    loadOlderMessages,
    conversations,
    conversationsCursor,
    conversationsLoading,
    conversationsLoaded,
    conversationsError,
    loadConversations,
    removeConversation,
    removeAllConversations,
    pending,
    pendingHere,
    waiting,
    lastAnswer,
    ask,
    retryQuestion,
    discardQuestion,
    openPendingQuestion,
    placeState,
    savePlace,
    isGuideSeen,
    markGuideSeen,
    enter,
    reset,
    forgetQuestion: clearPendingQuestion,
    keepQuestionOnlyFor: keepPendingQuestionOnlyFor,
    forgetLocalData,
  }
})
