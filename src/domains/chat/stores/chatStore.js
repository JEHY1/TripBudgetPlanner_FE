import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { ApiError } from '@/shared/api/client'
import { isUncertainResult, newIdempotencyKey } from '@/shared/api/idempotency'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import {
  ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE,
  ATTRACTION_UNAVAILABLE_MESSAGE,
  classifyAddPlaceNotFound,
  placeErrorText,
} from '@/domains/place/unavailable'
import { deleteChatConversation, getChatStatus, getTripConversation, listChatMessages, sendChatMessage } from '../api'
import { chatLoadErrorText, isTripMismatch, missingTarget, questionErrorText, questionOutcome } from '../errors'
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

/** 갱신할 때 보여 주던 메시지와 이어질 때까지 더 받는 페이지 수. 넘으면 최근 것부터 다시 보여 준다. */
const REFRESH_EXTRA_PAGES = 5

/** 저장된 답이 기다리던 질문의 것인지 볼 때 기기와 서버의 시계 차이로 봐 주는 시간 */
const CLOCK_GAP_MS = 60_000

/** @param {string} userId */
const guideKey = (userId) => `enjoytrip:chat-guide:v1:${encodeURIComponent(userId)}`

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {unknown} error */
const isNotFound = (error) => error instanceof ApiError && error.status === 404

/**
 * 여행별 상태를 나누는 키. "여행 없음"도 하나의 묶음이다.
 * @param {string | null} tripId
 */
const keyOf = (tripId) => tripId ?? ''

/** 한 여행(또는 "여행 없음")의 대화. 서버에도 여행마다 하나뿐이다. */
function createThread() {
  return {
    /** 아직 묻지 않았으면 null */
    conversation: /** @type {any} */ (null),
    /** 시간순 질문·답 */
    messages: /** @type {any[]} */ ([]),
    nextCursor: /** @type {string | null} */ (null),
    /** 서버의 대화를 확인했는지. 거짓이면 빈 대화인지 아직 모른다. */
    loaded: false,
    /** 불러오는 중. `loaded`면 보여 주던 대화를 뒤에서 갱신하는 중이다. */
    loading: false,
    loadingOlder: false,
    error: /** @type {string | null} */ (null),
    olderError: /** @type {string | null} */ (null),
    /** 뒤에서 갱신하지 못했다. 보여 주던 대화는 그대로 쓸 수 있다. */
    refreshError: /** @type {string | null} */ (null),
    /** 이 화면에서 받아 붙인 답의 수. 불러오는 사이 답이 왔는지 가린다. */
    answers: 0,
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
 * 끝나지 않았거나 실패한 질문. 여행마다 하나씩 남고, 서버가 한 사람의 질문을 한 번에 하나만 받으므로
 * 답을 기다리는 것은 모든 여행을 통틀어 하나다.
 * - `uncertain`: 앞선 전송을 서버가 처리했을 수 있다. 참인 동안은 키와 본문을 바꾸지 않는다
 * - `seen`: 물을 때 이미 보이던 메시지의 ID. 같은 글을 또 물어도 앞의 답과 헷갈리지 않게 한다
 * - `retryBlocked`: 혼잡해서 잠시 다시 보낼 수 없다
 * - `deleted`: 답하는 동안 대화를 지워서 끝났다. 사용자가 한 일이므로 오류처럼 보이지 않게 한다
 * @typedef {{
 *   runId: number, key: string, body: import('../pendingQuestion').QuestionBody, sentAt: number,
 *   phase: 'waiting' | 'failed', resending: boolean, uncertain: boolean, errorText: string | null,
 *   retryBlocked: boolean, deleted: boolean, seen: string[],
 * }} PendingQuestion
 */

/** 여행 도우미 챗봇(계약 D42). 대화는 여행마다 하나다. 화면을 떠나도 기다리던 질문이 이어지도록 상태를 여기에 둔다. */
export const useChatStore = defineStore('chat', () => {
  const tripStore = useTripStore()

  let ownerId = /** @type {string | null} */ (null)
  /** 세션이 끝나면 이 사용자의 요청을 모두 끊는다. 끊긴 요청은 토큰 갱신 뒤에도 다시 보내지 않는다. */
  let session = new AbortController()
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

  /* ---------- 보고 있는 여행 ---------- */

  /** 사용자가 "여행 없이"를 골랐는지. 챗봇을 새로 열면 앱의 현재 여행으로 돌아간다. */
  const withoutTrip = ref(false)
  const selectedTrip = computed(() => (withoutTrip.value || !tripStore.trip.id ? null : tripStore.trip))
  const selectedId = computed(() => selectedTrip.value?.id ?? null)
  /** 여행 목록을 받지 못해 어느 여행의 대화를 열지 모른다. "여행 없음"으로 잘못 묻지 않게 막는다. */
  const tripsUnknown = computed(() => !withoutTrip.value && !tripStore.trips.length && !!tripStore.loadError)
  let lastChoice = 0

  /**
   * 앱의 현재 여행을 바꾼다. 다른 곳에서 지운 여행이면 목록에서도 뺀다.
   * @param {string} tripId
   */
  async function selectAppTrip(tripId) {
    // 앞서 고른 여행을 불러오는 중이면, 이미 현재 여행이라도 다시 골라야 늦은 선택이 덮지 않는다.
    if (tripId === tripStore.currentId && !tripStore.selectionLoading) return
    try {
      await tripStore.selectTrip(tripId)
    } catch (error) {
      if (isNotFound(error)) await tripStore.refreshTripList().catch(() => undefined)
      throw error
    }
  }

  /**
   * 다른 여행의 대화로 옮긴다. null이면 "여행 없음" 대화다.
   * @param {string | null} tripId
   */
  async function chooseTrip(tripId) {
    const choice = ++lastChoice
    if (tripId !== null) await selectAppTrip(tripId)
    // 불러오는 사이 다른 것을 골랐으면 나중에 고른 것을 따른다.
    if (choice === lastChoice) withoutTrip.value = tripId === null
  }

  /**
   * 안내에 쓸 대화 이름
   * @param {string | null} tripId
   */
  function threadName(tripId) {
    if (tripId === null) return '여행 없음'
    return tripStore.trips.find((trip) => trip.id === tripId)?.name ?? '다른 여행'
  }

  /* ---------- 여행별 대화 ---------- */

  const threads = ref(/** @type {Record<string, ReturnType<typeof createThread>>} */ ({}))
  const blankThread = createThread()
  /** 보고 있는 대화를 뒤에서 갱신한 횟수. 화면이 스크롤 위치를 지키는 데 쓴다. */
  const refreshCount = ref(0)
  /** 보고 있는 여행의 대화 */
  const thread = computed(() => threads.value[keyOf(selectedId.value)] ?? blankThread)

  /**
   * 그 여행의 대화를 새 상태로 바꾼다. 바뀌기 전 대화의 늦은 응답은 버려진다.
   * @param {string | null} tripId
   * @param {boolean} [loaded] 서버에 대화가 없다고 이미 아는지
   */
  function resetThread(tripId, loaded = false) {
    threads.value[keyOf(tripId)] = { ...createThread(), loaded }
  }

  /**
   * 그 여행의 대화와 최근 질문·답을 서버에서 불러온다. 이미 불러온 대화는 그대로 보여 주면서 뒤에서 최신으로 바꾼다.
   * 응답은 요청한 여행의 상태에만 쓰므로, 그 사이 여행을 바꿔도 다른 대화를 덮지 않는다.
   * @param {string | null} [tripId]
   */
  async function loadThread(tripId = selectedId.value) {
    if (!ownerId || tripsUnknown.value) return
    const { signal } = session
    const key = keyOf(tripId)
    if (!threads.value[key]) resetThread(tripId)
    const target = threads.value[key]
    if (target.loading) return
    // 대화를 지우면 상태를 새로 만들므로, 지우기 전에 보낸 요청의 응답도 여기서 버려진다.
    const isStale = () => signal.aborted || threads.value[key] !== target
    target.loading = true
    target.error = null
    try {
      let found
      let answers
      do {
        // 불러오는 사이 답이 도착했으면 그 답이 빠진 응답일 수 있어 다시 받는다.
        answers = target.answers
        found = await findConversation(tripId, target, signal)
        if (isStale()) return
      } while (answers !== target.answers)
      applyFound(tripId, found)
    } catch (error) {
      if (isStale()) return
      if (target.loaded) target.refreshError = chatLoadErrorText(error, '최신 대화를 확인하지 못했어요.')
      else target.error = chatLoadErrorText(error, '대화를 불러오지 못했어요.')
      if (tripId && missingTarget(error) === 'trip') closeMissingTrip(tripId)
    } finally {
      target.loading = false
    }
  }

  /**
   * 서버에서 받은 대화를 반영한다. 같은 대화면 더 불러온 이전 메시지를 남기고,
   * 다른 곳에서 지워졌거나 새로 시작한 대화면 통째로 바꾼다.
   * @param {string | null} tripId
   * @param {{ conversation: any, messages: any[], nextCursor: string | null } | null} found
   */
  function applyFound(tripId, found) {
    const key = keyOf(tripId)
    const target = threads.value[key]
    if (target.loaded && key === keyOf(selectedId.value)) refreshCount.value++
    if (target.conversation && target.conversation.id !== found?.conversation.id) {
      threads.value[key] = { ...createThread(), ...found, loaded: true }
      return
    }
    Object.assign(target, { loaded: true, refreshError: null })
    if (!found) return
    target.conversation = found.conversation
    // 받은 것보다 오래된, 이미 불러온 메시지
    const overlap = target.messages.findIndex((item) => item.id === found.messages[0]?.id)
    if (overlap > 0 && found.nextCursor) {
      target.messages = [...target.messages.slice(0, overlap), ...found.messages]
    } else {
      target.messages = found.messages
      target.nextCursor = found.nextCursor
    }
    const question = questions.value[key]
    if (question?.phase === 'failed') takeSavedAnswer(question)
  }

  /**
   * 그 여행의 대화와 최근 질문·답. 아직 대화가 없으면 null.
   * 찾은 직후 지워지거나 다른 대화로 합쳐졌으면(404) 한 번 더 찾는다.
   * @param {string | null} tripId
   * @param {ReturnType<typeof createThread>} shown 지금 보여 주는 대화
   * @param {AbortSignal} signal
   */
  async function findConversation(tripId, shown, signal) {
    for (let again = true; ; again = false) {
      const conversation = await getTripConversation(tripId, signal)
      if (!conversation) return null
      try {
        return { conversation, ...(await listRecentMessages(conversation.id, shown, signal)) }
      } catch (error) {
        if (!again || !isNotFound(error)) throw error
      }
    }
  }

  /**
   * 최근 질문·답을 시간순으로 받는다. 다른 기기에서 많이 물어 보여 주던 메시지와 이어지지 않으면
   * 이전 페이지를 더 받아, 가운데가 빠지거나 더 불러온 메시지가 사라지지 않게 한다.
   * @param {string} id
   * @param {ReturnType<typeof createThread>} shown
   * @param {AbortSignal} signal
   */
  async function listRecentMessages(id, shown, signal) {
    let { items, nextCursor } = await listChatMessages(id, null, signal)
    const known = new Set(shown.conversation?.id === id ? shown.messages.map((item) => item.id) : [])
    for (let extra = 0; extra < REFRESH_EXTRA_PAGES; extra++) {
      if (!nextCursor || !known.size || items.some((item) => known.has(item.id))) break
      const page = await listChatMessages(id, nextCursor, signal)
      items = [...items, ...page.items]
      nextCursor = page.nextCursor
    }
    return { messages: items.reverse(), nextCursor }
  }

  /** 보고 있는 대화의 더 오래된 질문·답을 앞에 붙인다. */
  async function loadOlderMessages() {
    const { signal } = session
    const tripId = selectedId.value
    const target = thread.value
    const cursor = target.nextCursor
    if (!target.conversation || !cursor || target.loadingOlder) return
    target.loadingOlder = true
    target.olderError = null
    try {
      const page = await listChatMessages(target.conversation.id, cursor, signal)
      // 그 사이 갱신으로 시작 위치가 바뀌었으면 이어지지 않는 응답이다.
      if (signal.aborted || target.nextCursor !== cursor) return
      target.messages = joinById([...page.items].reverse(), target.messages)
      target.nextCursor = page.nextCursor
    } catch (error) {
      if (signal.aborted) return
      if (isNotFound(error) && threads.value[keyOf(tripId)] === target) {
        resetThread(tripId)
        void loadThread(tripId)
      } else target.olderError = chatLoadErrorText(error, '이전 대화를 더 불러오지 못했어요.')
    } finally {
      target.loadingOlder = false
    }
  }

  /**
   * 그 여행의 대화만 지운다. 이미 없는 대화면 지운 것으로 본다.
   * @param {string | null} tripId
   */
  async function removeConversation(tripId) {
    const { signal } = session
    const key = keyOf(tripId)
    const id = threads.value[key]?.conversation?.id
    if (!id) return
    const asked = questions.value[key]?.key
    try {
      await deleteChatConversation(id, signal)
    } catch (error) {
      if (signal.aborted || !isNotFound(error)) throw error
    }
    if (signal.aborted) return
    const question = questions.value[key]
    if (question && question.key === asked) endQuestion(question)
    // 지우는 사이 다른 기기에서 새로 시작한 대화를 받아 왔으면 그 대화는 남긴다.
    const shown = threads.value[key]?.conversation
    if (!shown || shown.id === id) resetThread(tripId, true)
  }

  /* ---------- 지워진 여행 ---------- */

  /**
   * 여행이 지워져 닫힌 대화. 화면이 안내에 쓴다.
   * `here`는 보고 있던 대화인지, `message`는 답을 받지 못한 질문이다.
   */
  const closedTrip = ref(/** @type {{ tripId: string, here: boolean, message: string } | null} */ (null))

  /**
   * 보고 있던 여행이 지워졌으면 "여행 없음"으로 옮긴다. 앱은 다른 여행을 저절로 고르므로,
   * 사용자가 고르지 않은 여행에 묻거나 담지 않게 한다.
   * @param {string} tripId
   */
  function leaveTrip(tripId) {
    if (withoutTrip.value || tripStore.currentId !== tripId) return
    withoutTrip.value = true
    closedTrip.value = { tripId, here: true, message: questions.value[tripId]?.body.message ?? '' }
  }

  /**
   * 지워진 여행의 대화 상태를 비운다. 서버의 대화는 여행과 함께 지워진다.
   * @param {string} tripId
   */
  function forgetTrip(tripId) {
    const question = questions.value[tripId]
    if (question) {
      if (closedTrip.value?.tripId !== tripId) closedTrip.value = { tripId, here: false, message: question.body.message }
      endQuestion(question)
    }
    delete threads.value[tripId]
    for (const id of Object.keys(saves.value)) if (id.startsWith(`${tripId}:`)) delete saves.value[id]
  }

  /**
   * 서버가 없는 여행이라고 알려 주면 대화를 닫고 여행 목록을 맞춘다.
   * @param {string} tripId
   */
  function closeMissingTrip(tripId) {
    leaveTrip(tripId)
    forgetTrip(tripId)
    void tripStore.refreshTripList().catch(() => undefined)
  }

  // 앱이 다음 여행을 고르기 전에 알아야 하므로 바로 실행한다.
  watch(
    () => tripStore.trips.map((trip) => trip.id),
    (ids, before) => {
      const removed = before.filter((id) => !ids.includes(id))
      if (!removed.length) return
      if (removed.includes(tripStore.currentId)) leaveTrip(tripStore.currentId)
      // 로그아웃도 여행 목록을 비운다. 그때는 세션이 끊기므로 이어 갈 질문을 지우지 않는다.
      const { signal } = session
      queueMicrotask(() => {
        if (!signal.aborted) removed.forEach(forgetTrip)
      })
    },
    { flush: 'sync' },
  )

  /* ---------- 질문과 답 ---------- */

  const questions = ref(/** @type {Record<string, PendingQuestion>} */ ({}))
  /** 보고 있는 여행의 끝나지 않은 질문 */
  const pending = computed(() => questions.value[keyOf(selectedId.value)] ?? null)
  /** 보고 있는 대화의 메시지. 갱신으로 먼저 받은 답은 기다리던 질문이 끝날 때까지 빼서 같은 질문이 두 번 보이지 않게 한다. */
  const visibleMessages = computed(() => {
    const saved = pending.value && findSavedAnswer(pending.value)
    return saved ? thread.value.messages.filter((item) => item !== saved) : thread.value.messages
  })
  /** 다른 여행에 남은 질문. 답을 기다리는 것을 먼저 알린다. */
  const pendingElsewhere = computed(() => {
    const others = Object.values(questions.value).filter((question) => question !== pending.value)
    return others.find((question) => question.phase === 'waiting') ?? others[0] ?? null
  })
  /** 어느 여행이든 답을 기다리는 중인지 */
  const waiting = computed(() => Object.values(questions.value).some((question) => question.phase === 'waiting'))
  /** 마지막으로 도착한 답. 화면이 낭독과 스크롤, 알림에 쓴다. `here`는 보고 있는 대화의 답인지다. */
  const lastAnswer = ref(/** @type {{ message: any, tripId: string | null, here: boolean } | null} */ (null))

  /**
   * 보고 있는 여행의 대화에 질문을 보낸다. 답을 기다리는 중이면 보내지 않는다.
   * @param {string} message
   * @returns {boolean} 보냈는지
   */
  function ask(message) {
    if (!ownerId || waiting.value || !message.trim() || !thread.value.loaded) return false
    startQuestion({ conversationId: thread.value.conversation?.id ?? null, tripId: selectedId.value, message })
    return true
  }

  /**
   * 새 키로 질문 하나를 시작한다.
   * @param {import('../pendingQuestion').QuestionBody} body
   */
  function startQuestion(body) {
    const group = keyOf(body.tripId)
    questions.value[group] = {
      runId: 0,
      key: newIdempotencyKey(),
      body: Object.freeze({ ...body }),
      sentAt: Date.now(),
      phase: 'waiting',
      resending: false,
      uncertain: false,
      errorText: null,
      retryBlocked: false,
      deleted: false,
      seen: threads.value[group]?.messages.map((item) => item.id) ?? [],
    }
    void runQuestion(questions.value[group])
  }

  /**
   * 응답은 받지 못했지만 서버에 저장되어, 대화를 갱신하며 받은 답
   * @param {PendingQuestion} question
   */
  function findSavedAnswer({ body, sentAt, seen }) {
    return threads.value[keyOf(body.tripId)]?.messages.find(
      (item) =>
        item.question === body.message && !seen.includes(item.id) && Date.parse(item.createdAt) >= sentAt - CLOCK_GAP_MS,
    )
  }

  /**
   * 결과를 모른 채 실패한 질문의 답이 이미 대화에 있으면 질문을 끝낸다.
   * @param {PendingQuestion} question
   * @returns {boolean} 끝냈는지
   */
  function takeSavedAnswer(question) {
    const message = question.uncertain && findSavedAnswer(question)
    if (!message) return false
    const { tripId } = question.body
    endQuestion(question)
    void loadStatus()
    lastAnswer.value = { message, tripId, here: tripId === selectedId.value }
    return true
  }

  /** @param {PendingQuestion} question */
  function endQuestion(question) {
    delete questions.value[keyOf(question.body.tripId)]
    forgetStored(question)
  }

  /**
   * 저장소에는 마지막으로 보낸 질문 하나만 있으므로, 다른 여행의 질문은 지우지 않는다.
   * @param {PendingQuestion} question
   */
  function forgetStored(question) {
    if (ownerId && readPendingQuestion(ownerId)?.key === question.key) clearPendingQuestion()
  }

  /**
   * 질문을 보내고 답이 확정될 때까지 정해진 만큼만 다시 보낸다. 키와 본문은 바꾸지 않는다.
   * @param {PendingQuestion} question
   * @param {boolean} resending 이미 보낸 적이 있는 질문인지
   */
  async function runQuestion(question, resending = false) {
    if (!ownerId) return
    const { signal } = session
    const runId = ++lastRunId
    Object.assign(question, { runId, resending, phase: 'waiting', errorText: null })
    const { key, body, sentAt } = question
    writePendingQuestion({ userId: ownerId, key, body, sentAt })
    /** 그 사이 로그아웃, 삭제, 새 질문으로 끝난 전송이면 결과를 버린다. */
    const isCurrent = () => !signal.aborted && questions.value[keyOf(body.tripId)]?.runId === runId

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
   * 답을 질문한 여행의 대화에 붙인다.
   * @param {PendingQuestion} question
   * @param {any} result
   */
  function receiveAnswer(question, { conversation, message, usage }) {
    const { tripId, conversationId } = question.body
    endQuestion(question)
    const target = threads.value[keyOf(tripId)]
    if (target?.conversation && target.conversation.id !== conversation.id) {
      // 다른 곳에서 지우고 새로 시작한 대화에 이어졌다.
      resetThread(tripId)
      void loadThread(tripId)
    } else if (target?.loaded || target?.loading) {
      const known = target.conversation
      target.answers++
      target.conversation = conversation
      target.messages = joinById(target.messages, [message])
      // 불러오는 중이면 `loadThread`가 다시 받아 채운다.
      if (!target.loading && (!conversationId || !known)) void fillEarlierMessages(tripId, target)
    }
    applyUsage(usage)
    lastAnswer.value = { message, tripId, here: tripId === selectedId.value }
  }

  /**
   * 대화가 없는 줄 알고 물었는데 다른 기기에서 만든 대화에 이어졌을 수 있어, 앞의 질문·답을 채운다.
   * 실패하면 도착한 답은 둔 채 대화를 다시 불러오고, 그래도 안 되면 화면이 "다시 시도"를 보여 준다.
   * @param {string | null} tripId
   * @param {ReturnType<typeof createThread>} target
   */
  async function fillEarlierMessages(tripId, target) {
    const { signal } = session
    const isStale = () => signal.aborted || threads.value[keyOf(tripId)] !== target
    try {
      const page = await listChatMessages(target.conversation.id, null, signal)
      if (isStale()) return
      target.messages = joinById([...page.items].reverse(), target.messages)
      target.nextCursor = page.nextCursor
    } catch {
      if (isStale()) return
      target.loaded = false
      await loadThread(tripId)
    }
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
    if (takeSavedAnswer(question)) return
    if (!question.uncertain) forgetStored(question)

    if (error instanceof ApiError && error.code === 'CHAT_BUSY') {
      question.retryBlocked = true
      setTimeout(() => (question.retryBlocked = false), (error.retryAfterSeconds ?? 3) * 1000)
    }
    // 늦은 실패도 횟수에 들어가고, 꺼졌을 수도 있으므로 상태를 다시 읽는다.
    void loadStatus()
    const { tripId } = question.body
    const missing = missingTarget(error)
    if (isTripMismatch(error)) void reloadMismatched(question)
    else if (missing === 'conversation') {
      question.deleted = true
      void reloadForQuestion(question)
    } else if (missing === 'trip' && tripId) closeMissingTrip(tripId)
    else if (missing === 'unknown') {
      if (tripId) void tripStore.refreshTripList().catch(() => undefined)
      void checkConversation(question)
    }
  }

  /**
   * 질문이 가리키던 대화가 더는 맞지 않을 때, 그 여행의 대화를 서버에서 다시 받는다.
   * 다시 물을 때 옛 대화 ID를 쓰지 않게 질문에서도 뺀다. 질문은 사용자가 눌러야만 다시 보낸다.
   * @param {PendingQuestion} question
   */
  async function reloadForQuestion(question) {
    const { tripId } = question.body
    question.body = Object.freeze({ ...question.body, conversationId: null })
    resetThread(tripId)
    await loadThread(tripId)
  }

  /**
   * 대화를 다시 불러온 뒤에 안내한다.
   * @param {PendingQuestion} question
   */
  async function reloadMismatched(question) {
    const text = question.errorText
    Object.assign(question, { retryBlocked: true, errorText: '이 여행의 대화를 다시 불러오고 있어요.' })
    await reloadForQuestion(question)
    Object.assign(question, { retryBlocked: false, errorText: text })
  }

  /**
   * 서버가 무엇이 없는지 알려 주지 않은 404면, 대화가 남아 있는지 직접 확인한다.
   * @param {PendingQuestion} question
   */
  async function checkConversation(question) {
    const { signal } = session
    const { conversationId, tripId } = question.body
    if (!conversationId) return
    try {
      await listChatMessages(conversationId, null, signal)
    } catch (error) {
      const isCurrent = !signal.aborted && questions.value[keyOf(tripId)]?.runId === question.runId
      if (isCurrent && question.phase === 'failed' && isNotFound(error)) await reloadForQuestion(question)
    }
  }

  /**
   * 보고 있는 대화의 실패한 질문을 다시 보낸다. 앞선 전송의 결과를 모르면 같은 키와 처음 본문으로,
   * 결과가 확정됐으면 새 키로 묻는다. 어느 쪽이든 처음 질문한 여행을 따른다.
   */
  function retryQuestion() {
    const question = pending.value
    if (!question || question.phase !== 'failed' || question.retryBlocked || waiting.value) return
    if (question.uncertain) {
      void runQuestion(question, true)
      return
    }
    const { conversation, loaded } = thread.value
    startQuestion({ ...question.body, conversationId: loaded ? (conversation?.id ?? null) : question.body.conversationId })
  }

  /**
   * 실패한 질문을 버린다.
   * @returns {string} 고쳐 쓸 수 있게 돌려주는 질문
   */
  function discardQuestion() {
    const question = pending.value
    if (question?.phase !== 'failed') return ''
    endQuestion(question)
    return question.body.message
  }

  /** 다른 여행에 남은 질문의 대화로 간다. */
  async function openPendingElsewhere() {
    if (pendingElsewhere.value) await chooseTrip(pendingElsewhere.value.body.tripId)
  }

  /* ---------- 추천 장소 담기 ---------- */

  /** `여행 id:관광지 id`별 담기 상태. 결과를 모르는 실패는 키를 남겨 같은 키로 다시 보낸다. */
  const saves = ref(/** @type {Record<string, { key: string | null, saving: boolean, error: string | null }>} */ ({}))
  /** "여행 없음" 대화에서 관광지마다 마지막으로 고른 담을 여행 */
  const saveTargets = ref(/** @type {Record<string, string>} */ ({}))

  /** @param {string | null} tripId @param {string} attractionId */
  const saveId = (tripId, attractionId) => `${keyOf(tripId)}:${attractionId}`

  /** @param {string} tripId @param {string} attractionId */
  const isSavedIn = (tripId, attractionId) =>
    !!tripStore.workspaces
      .find((workspace) => workspace.trip.id === tripId)
      ?.places.some((place) => place.attractionId === attractionId)

  /**
   * 카드에 보여 줄 담기 상태. 담을 곳은 그 대화의 여행이고, "여행 없음"이면 카드마다 고른 여행이다.
   * 이미 담겼는지는 여행의 장소 목록으로 판단한다.
   * @param {string} attractionId
   * @returns {{ state: 'ready' | 'saving' | 'saved' | 'completed', error: string | null }}
   */
  function placeState(attractionId) {
    const trip = selectedTrip.value
    const tripId = trip?.id ?? saveTargets.value[attractionId] ?? null
    if (tripId && isSavedIn(tripId, attractionId)) return { state: 'saved', error: null }
    const save = saves.value[saveId(tripId, attractionId)]
    if (save?.saving) return { state: 'saving', error: null }
    return trip && isTripCompleted(trip)
      ? { state: 'completed', error: null }
      : { state: 'ready', error: save?.error ?? null }
  }

  /**
   * "여행 없음" 대화의 추천 장소를 담을 여행을 고른다. 앱의 현재 여행은 바뀌지만 대화는 그대로 둔다.
   * @param {string} tripId
   */
  async function chooseSaveTrip(tripId) {
    lastChoice++
    withoutTrip.value = true
    await selectAppTrip(tripId)
  }

  /**
   * 추천 장소를 그 대화의 여행에 담는다. 담는 중이거나 이미 담겼으면 다시 보내지 않는다.
   * @param {string} attractionId
   * @param {string | null} [target] "여행 없음" 대화에서 고른 담을 여행
   * @returns {Promise<boolean>} 이번에 담았는지
   */
  async function savePlace(attractionId, target = null) {
    const fromNoTrip = selectedId.value === null
    const tripId = selectedId.value ?? target
    // 담기는 앱의 현재 여행에만 할 수 있다.
    if (!tripId || tripStore.currentId !== tripId) return false
    if (fromNoTrip) saveTargets.value[attractionId] = tripId
    if (placeState(attractionId).state !== 'ready') return false
    const { signal } = session
    const id = saveId(tripId, attractionId)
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
      if (isSavedIn(tripId, attractionId)) {
        delete saves.value[id]
        return true
      }
      const tripStillListed = tripStore.trips.some((item) => item.id === tripId)
      if (isNotFound(error) && !tripStillListed) {
        // 보고 있던 여행이면 대화도 닫혔으므로 카드가 아니라 화면이 알린다(`closedTrip`).
        delete saves.value[id]
        if (fromNoTrip) {
          delete saveTargets.value[attractionId]
          saves.value[saveId(null, attractionId)] = { key: null, saving: false, error: TRIP_GONE_MESSAGE }
        }
        return false
      }
      const cause = classifyAddPlaceNotFound(error, {
        tripListRefreshed: !tripStore.isTripListUnverifiedAfter(error),
        tripStillListed,
      })
      let text = placeErrorText(error, '장소를 담지 못했어요. 다시 시도해 주세요.')
      if (cause === 'attraction-gone') text = ATTRACTION_UNAVAILABLE_MESSAGE
      else if (cause === 'unknown') text = ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE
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
   * 챗봇 화면에 들어올 때 부른다. 앱의 현재 여행의 대화를 열고, 새로고침 전에 기다리던 질문이 있으면 이어 간다.
   * @param {string} userId
   */
  function enter(userId) {
    if (ownerId !== userId) {
      reset()
      ownerId = userId
      const stored = readPendingQuestion(userId)
      if (stored) resumeQuestion(stored)
    }
    lastChoice++
    withoutTrip.value = false
    void loadStatus()
    void loadThread()
  }

  /** @param {import('../pendingQuestion').StoredQuestion} stored */
  function resumeQuestion({ key, body, sentAt }) {
    const group = keyOf(body.tripId)
    questions.value[group] = {
      runId: 0,
      key,
      body: Object.freeze(body),
      sentAt,
      phase: 'failed',
      resending: false,
      uncertain: true,
      errorText: '답을 받지 못한 질문이 있어요. 다시 시도하면 같은 질문의 답을 이어서 확인해요.',
      retryBlocked: false,
      deleted: false,
      seen: [],
    }
    if (Date.now() - sentAt <= AUTO_RESUME_LIMIT_MS) void runQuestion(questions.value[group], true)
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
    lastChoice++
    questions.value = {}
    threads.value = {}
    lastAnswer.value = null
    closedTrip.value = null
    saves.value = {}
    saveTargets.value = {}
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
    tripsUnknown,
    chooseTrip,
    threadName,
    thread,
    visibleMessages,
    refreshCount,
    loadThread,
    loadOlderMessages,
    removeConversation,
    closedTrip,
    pending,
    pendingElsewhere,
    waiting,
    lastAnswer,
    ask,
    retryQuestion,
    discardQuestion,
    openPendingElsewhere,
    placeState,
    chooseSaveTrip,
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
