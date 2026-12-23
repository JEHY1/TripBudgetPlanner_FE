<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChatComposer from '@/domains/chat/components/ChatComposer.vue'
import ChatExchange from '@/domains/chat/components/ChatExchange.vue'
import ChatGuideSheet from '@/domains/chat/components/ChatGuideSheet.vue'
import ChatPendingQuestion from '@/domains/chat/components/ChatPendingQuestion.vue'
import ChatTripSheet from '@/domains/chat/components/ChatTripSheet.vue'
import { useKeyboardViewport } from '@/domains/chat/composables/useKeyboardViewport'
import { chatLoadErrorText } from '@/domains/chat/errors'
import { noticeTexts } from '@/domains/chat/labels'
import { useChatStore } from '@/domains/chat/stores/chatStore'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'

const router = useRouter()
const auth = useAuthStore()
const tripStore = useTripStore()
const chat = useChatStore()
const {
  status,
  statusState,
  selectedTrip,
  tripsUnknown,
  thread,
  visibleMessages,
  refreshCount,
  pending,
  pendingElsewhere,
  waiting,
  lastAnswer,
  closedTrip,
} = storeToRefs(chat)
const toast = useToast()
const { style: viewportStyle, compact } = useKeyboardViewport()

const draft = ref('')
const composer = ref(/** @type {InstanceType<typeof ChatComposer> | null} */ (null))
const scroller = ref(/** @type {HTMLElement | null} */ (null))
const content = ref(/** @type {HTMLElement | null} */ (null))

/* ---------- 쓸 수 있는지 ---------- */

const usage = computed(() => status.value?.usage ?? null)

/** 질문을 보낼 수 없는 이유. null이면 보낼 수 있다. */
const blockedText = computed(() => {
  if (statusState.value === 'unsupported') return '여행 도우미는 아직 준비 중이에요. 조금만 기다려 주세요.'
  if (statusState.value === 'error') return '지금은 여행 도우미를 쓸 수 없어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'
  if (tripsUnknown.value) return '여행 정보를 불러온 뒤에 물어볼 수 있어요.'
  if (!status.value) return null
  if (!status.value.available) {
    return status.value.unavailableReason === 'SERVICE_LIMIT_REACHED'
      ? '오늘은 여행 도우미 이용이 모두 끝났어요. 내일 다시 물어봐 주세요. 지난 대화는 볼 수 있어요.'
      : '지금은 여행 도우미가 쉬고 있어요. 지난 대화는 보거나 지울 수 있어요.'
  }
  if (usage.value.remaining <= 0) return '오늘 물어볼 수 있는 횟수를 모두 썼어요. 내일 다시 물어봐 주세요.'
  return null
})
const canAsk = computed(() => statusState.value === 'ready' && !blockedText.value && thread.value.loaded)
/** 여행을 바꾼 직후처럼 대화가 있는지 아직 모르는 동안. 빈 대화로 보이지 않게 한다. */
const threadLoading = computed(
  () => !thread.value.loaded && !thread.value.error && !tripsUnknown.value && statusState.value !== 'unsupported',
)
const threadError = computed(() => (statusState.value === 'unsupported' ? null : thread.value.error))
function retryStatus() {
  void chat.loadStatus()
  void chat.loadThread()
}

/** 한도가 풀리는 시각(한국 자정)이 지나면 상태를 다시 읽는다. */
let resetTimer = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined)
watch(
  () => (blockedText.value && usage.value ? Date.parse(usage.value.resetsAt) : null),
  (resetsAt) => {
    clearTimeout(resetTimer)
    const left = (resetsAt ?? 0) - Date.now()
    if (left > 0) resetTimer = setTimeout(() => void chat.loadStatus(), left + 1000)
  },
)
onBeforeUnmount(() => clearTimeout(resetTimer))

/** 키보드가 올라온 낮은 화면에서는 빠른 질문이 마지막 답을 밀어내지 않게 감춘다. */
const quickQuestions = computed(() =>
  canAsk.value && !(compact.value && thread.value.messages.length)
    ? status.value.quickQuestions.filter((/** @type {any} */ item) => !item.requiresTrip || selectedTrip.value)
    : [],
)

/* ---------- 처음 안내 ---------- */

const guideOpen = ref(false)
watch(
  () => status.value?.available === true,
  (available) => {
    if (available && !chat.isGuideSeen()) guideOpen.value = true
  },
  { immediate: true },
)
function closeGuide() {
  chat.markGuideSeen()
  guideOpen.value = false
}

/* ---------- 질문 ---------- */

/** @param {string} message */
function ask(message) {
  if (!canAsk.value) return false
  return chat.ask(message)
}
function sendDraft() {
  if (ask(draft.value.trim())) draft.value = ''
}
/** 실패한 질문을 입력칸으로 되돌린다. 그 사이 쓰던 글이 있으면 뒤에 남긴다. */
async function editQuestion() {
  draft.value = [chat.discardQuestion(), draft.value].filter(Boolean).join('\n')
  await nextTick()
  composer.value?.focus()
}
async function openElsewhere() {
  try {
    await chat.openPendingElsewhere()
  } catch {
    toast.show('여행 정보를 불러오지 못했어요. 다시 시도해 주세요.')
  }
}

/* 여행이 지워져 대화가 닫히면 알리고, 답을 받지 못한 질문은 잃지 않게 입력칸으로 되돌린다. */
watch(closedTrip, (closed) => {
  if (!closed) return
  if (!closed.here) {
    toast.show('질문한 여행이 지워져서 답을 받을 수 없어요.', 4000)
    return
  }
  toast.show('이 여행이 지워져서 대화도 함께 지워졌어요.', 4000)
  draft.value = [closed.message, draft.value].filter(Boolean).join('\n')
})

/* ---------- 대화 지우기 ---------- */

/** 지우려는 대화의 여행. 확인하는 동안 보고 있는 여행이 바뀌어도 이 대화만 지운다. */
const deleteTarget = ref(/** @type {{ tripId: string | null } | null} */ (null))
const deleting = ref(false)
const deleteError = ref(/** @type {string | null} */ (null))

function askDelete() {
  deleteError.value = null
  deleteTarget.value = { tripId: selectedTrip.value?.id ?? null }
}
async function confirmDelete() {
  if (!deleteTarget.value || deleting.value) return
  deleting.value = true
  deleteError.value = null
  try {
    await chat.removeConversation(deleteTarget.value.tripId)
    toast.show('대화를 지웠어요.')
    deleteTarget.value = null
    // 누른 삭제 버튼이 사라지므로 초점을 대화로 옮긴다.
    await nextTick()
    scroller.value?.focus({ preventScroll: true })
  } catch (error) {
    deleteError.value = chatLoadErrorText(error, '대화를 지우지 못했어요.')
  } finally {
    deleting.value = false
  }
}

/* ---------- 여행 고르기와 담기 ---------- */

/** 열려 있는 여행 고르기. `card`가 있으면 고른 뒤 그 장소를 담는다. */
const tripSheet = ref(/** @type {{ card: any } | null} */ (null))

/** @param {any} card */
async function addPlace(card) {
  if (!selectedTrip.value) {
    tripSheet.value = { card }
    return
  }
  if (await chat.savePlace(card.attractionId)) toast.show(`‘${card.name}’ 장소를 내 여행에 담았어요.`)
}
/** @param {string | null} tripId */
async function onTripChosen(tripId) {
  const card = tripSheet.value?.card
  tripSheet.value = null
  if (!card) return
  if (await chat.savePlace(card.attractionId, tripId)) toast.show(`‘${card.name}’ 장소를 ‘${chat.threadName(tripId)}’에 담았어요.`)
  else if (chat.placeState(card.attractionId).state === 'saved') toast.show('이미 이 여행에 담겨 있는 장소예요.')
}
async function retryTrips() {
  if (auth.user) await tripStore.initialize(auth.user.id, true).catch(() => undefined)
}

/* ---------- 스크롤 ---------- */

/**
 * 맨 아래를 보고 있는지
 * @param {HTMLElement} box
 * @param {number} gap 맨 아래로 봐 줄 여유(px)
 */
const isAtEnd = (box, gap) => box.scrollHeight - box.scrollTop - box.clientHeight <= gap

async function scrollToEnd() {
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
}
/** 새 답은 질문부터 읽을 수 있게 그 질문을 맨 위로 올린다. 짧은 답이면 끝까지 보인다. */
async function showLastExchange() {
  await nextTick()
  const last = [...(content.value?.querySelectorAll('[data-exchange]') ?? [])].pop()
  if (last && scroller.value) {
    scroller.value.scrollTop += last.getBoundingClientRect().top - scroller.value.getBoundingClientRect().top - 8
  }
}
async function loadOlder() {
  const box = scroller.value
  const opened = thread.value
  const before = box ? box.scrollHeight - box.scrollTop : 0
  await chat.loadOlderMessages()
  await nextTick()
  // 그 사이 다른 여행의 대화로 옮겼으면 그 화면의 위치를 건드리지 않는다.
  if (!box || thread.value !== opened) return
  box.scrollTop = box.scrollHeight - before
  // 더 볼 것이 없어 버튼이 사라지면 초점을 대화에 둔다.
  if (!thread.value.nextCursor && document.activeElement === document.body) box.focus({ preventScroll: true })
}

watch(
  () => [pending.value?.runId, pending.value?.phase],
  () => {
    if (pending.value) void scrollToEnd()
  },
)
watch(threadLoading, (loading) => {
  if (!loading) void scrollToEnd()
})
/* 뒤에서 갱신해도 보던 곳을 지킨다. 화면이 바뀌기 전에 위치를 재고, 맨 아래를 보고 있었으면 새 메시지까지 내린다. */
watch(refreshCount, async () => {
  const box = scroller.value
  if (!box) return
  if (isAtEnd(box, 24)) {
    await scrollToEnd()
    return
  }
  const top = box.getBoundingClientRect().top
  const seen = [...(content.value?.querySelectorAll('[data-exchange]') ?? [])].find(
    (item) => item.getBoundingClientRect().bottom > top,
  )
  const before = seen?.getBoundingClientRect().top ?? 0
  await nextTick()
  if (seen?.isConnected) box.scrollTop += seen.getBoundingClientRect().top - before
})
async function retryRefresh() {
  await chat.loadThread()
  await nextTick()
  // 안내와 함께 누른 버튼이 사라지면 초점을 대화에 둔다.
  if (!thread.value.refreshError && document.activeElement === document.body) scroller.value?.focus({ preventScroll: true })
}
/* 여행을 바꾸면 그 여행의 대화를 연다. 여행 목록을 늦게 받은 경우도 같다. */
watch([() => selectedTrip.value?.id, tripsUnknown], () => {
  announcement.value = ''
  void chat.loadThread()
  void scrollToEnd()
})

/* 키보드가 올라와 대화 영역이 줄어도 보고 있던 아래쪽이 그대로 보이게 한다. */
let sizeObserver = /** @type {ResizeObserver | null} */ (null)
onMounted(() => {
  if (auth.user) chat.enter(auth.user.id)
  void scrollToEnd()
  if (typeof ResizeObserver === 'undefined' || !scroller.value) return
  let height = scroller.value.clientHeight
  sizeObserver = new ResizeObserver(() => {
    const box = scroller.value
    if (!box) return
    const change = height - box.clientHeight
    height = box.clientHeight
    // 영역이 커져도 이미 맨 아래면 더 올리지 않는다.
    if (change < 0 && isAtEnd(box, 1)) return
    box.scrollTop += change
  })
  sizeObserver.observe(scroller.value)
})
onBeforeUnmount(() => sizeObserver?.disconnect())

/* ---------- 낭독기 안내 ---------- */

/** 새로 생긴 일만 읽어 준다. 대화 목록 자체는 실시간 영역이 아니라서 지난 대화를 열어도 읽지 않는다. */
const announcement = ref('')
watch(waiting, (now) => {
  if (now && pending.value) announcement.value = '질문을 보냈어요. 답을 기다리고 있어요.'
})
watch(lastAnswer, (answer) => {
  // 다른 여행의 답은 앱 전체에서 알린다(`useAnswerToast`).
  if (!answer?.here) return
  const { message } = answer
  const places = message.places.length ? `추천 장소 ${message.places.length}곳이 있어요.` : ''
  announcement.value = ['답이 도착했어요.', message.answer, ...noticeTexts(message.notices), places].join(' ')
  void showLastExchange()
})

function goBack() {
  if (window.history.state?.back) router.back()
  else void router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg" :style="viewportStyle" :class="{ compact }">
    <SubPageHeader title="여행 도우미" @back="goBack">
      <div class="tools">
        <button v-if="thread.conversation" type="button" aria-label="대화 지우기" @click="askDelete"><AppIcon name="trash" :size="21" /></button>
        <button type="button" aria-label="이용 안내" @click="guideOpen = true"><AppIcon name="info" :size="21" /></button>
      </div>
    </SubPageHeader>

    <div class="context">
      <button v-if="tripStore.loadError" type="button" class="trip" @click="retryTrips">
        여행 정보를 불러오지 못했어요. <b>다시 시도</b>
      </button>
      <button v-else type="button" class="trip" @click="tripSheet = { card: null }">
        <AppIcon name="compass" :size="16" />
        <span class="ellipsis">{{ selectedTrip ? `${selectedTrip.name} 기준` : '여행 없이 답해요' }}</span>
        <b>{{ selectedTrip ? '바꾸기' : '여행 고르기' }}</b>
      </button>
      <span v-if="usage" class="usage">오늘 {{ usage.remaining }}번 남음</span>
    </div>

    <div ref="scroller" class="scroller" tabindex="0" role="region" aria-label="대화 내용">
      <div ref="content" class="content">
        <p v-if="threadLoading" class="state" role="status">대화를 불러오는 중이에요…</p>
        <div v-else-if="threadError" class="state" role="alert">
          <p>{{ threadError }}</p>
          <button type="button" @click="chat.loadThread()">다시 시도</button>
        </div>
        <template v-else>
          <div v-if="thread.nextCursor" class="older">
            <p v-if="thread.olderError" role="alert">{{ thread.olderError }}</p>
            <button type="button" :aria-disabled="thread.loadingOlder" @click="loadOlder">
              {{ thread.loadingOlder ? '불러오는 중이에요…' : '이전 대화 더 보기' }}
            </button>
          </div>
          <div v-if="!thread.messages.length && !pending" class="welcome">
            <h2>무엇이 궁금하세요?</h2>
            <p>가 볼 만한 곳, 축제, 앱 사용법을 물어보세요. 추천한 장소는 담기를 눌러야 여행에 담겨요.</p>
            <p v-if="status?.available && status.weatherAvailable === false" class="hint">지금은 날씨 예보 없이 답해요.</p>
          </div>
        </template>

        <ChatExchange
          v-for="message in visibleMessages"
          :key="message.id"
          data-exchange
          :message="message"
          :place-state="chat.placeState"
          @add="addPlace"
        />
        <ChatPendingQuestion
          v-if="pending"
          :question="pending"
          :retry-disabled="waiting"
          @retry="chat.retryQuestion()"
          @edit="editQuestion"
        />

        <p v-if="statusState === 'loading'" class="state" role="status">여행 도우미를 준비하고 있어요…</p>
        <div v-if="quickQuestions.length && !pending" class="quick" role="group" aria-label="빠른 질문">
          <button
            v-for="item in quickQuestions"
            :key="item.id"
            type="button"
            :aria-disabled="waiting"
            @click="ask(item.text)"
          >
            {{ item.text }}
          </button>
        </div>
      </div>
    </div>

    <div class="bottom">
      <div v-if="pendingElsewhere" class="elsewhere">
        <span>
          ‘{{ chat.threadName(pendingElsewhere.body.tripId) }}’ 대화에서
          {{ pendingElsewhere.phase === 'waiting' ? '답을 기다리고 있어요.' : '답을 받지 못했어요.' }}
        </span>
        <button type="button" @click="openElsewhere">보기</button>
      </div>
      <!-- 상태도 불러오지 못했으면 아래 안내의 "다시 시도"가 대화까지 다시 불러온다. -->
      <div v-if="thread.refreshError && statusState === 'ready'" class="blocked stale" role="status">
        <span>{{ thread.refreshError }}</span>
        <button type="button" :aria-disabled="thread.loading" @click="retryRefresh">
          {{ thread.loading ? '확인하는 중…' : '다시 시도' }}
        </button>
      </div>
      <div v-if="blockedText" class="blocked" role="status">
        <span>{{ blockedText }}</span>
        <button v-if="statusState !== 'ready'" type="button" @click="retryStatus">다시 시도</button>
      </div>
      <ChatComposer
        ref="composer"
        v-model="draft"
        :max-length="status?.maxMessageLength"
        :blocked="!!blockedText || !!threadError"
        :waiting="waiting || statusState === 'loading' || threadLoading"
        @send="sendDraft"
      />
      <p class="caution">AI 답은 틀릴 수 있어요. 개인정보는 적지 마세요.</p>
    </div>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <ChatGuideSheet v-if="guideOpen" :retention-days="status?.retentionDays" @close="closeGuide" />
    <ChatTripSheet
      v-else-if="tripSheet"
      :saving="!!tripSheet.card"
      @close="tripSheet = null"
      @chosen="onTripChosen"
      @create="router.push('/trips/new')"
    />
    <ConfirmSheet
      v-else-if="deleteTarget"
      title="이 대화를 지울까요?"
      subtitle="지운 대화는 되돌릴 수 없어요."
      :confirm-label="deleting ? '지우는 중이에요…' : '지우기'"
      :pending="deleting"
      :error="deleteError"
      @confirm="confirmDelete"
      @close="deleteTarget = null"
    >
      <p>‘{{ chat.threadName(deleteTarget.tripId) }}’ 대화만 지우고, 다른 대화는 그대로 있어요.</p>
      <p>오늘 쓴 질문 횟수는 돌아오지 않아요. 여행에 담은 장소는 그대로 있어요.</p>
      <p v-if="pending">아직 답을 받지 못한 질문도 함께 지워져서, 그 답은 볼 수 없어요.</p>
    </ConfirmSheet>
  </FullScreenLayout>
</template>

<style scoped>
.tools {
  flex: none;
  display: flex;
  margin-left: auto;
}
.tools button {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
}
.context {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px 6px;
  border-bottom: 1px solid var(--color-line);
}
.trip {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--color-text-sub);
  text-align: left;
}
.trip svg {
  flex: none;
  color: var(--color-brand);
}
.trip b {
  flex: none;
  color: var(--color-brand);
}
.usage {
  flex: none;
  font-size: 12px;
  color: var(--color-text-muted);
}
.scroller {
  /* 안의 낭독기용 글자(.sr-only)가 이 영역을 벗어나 앱 화면 전체를 늘리고 밀어 올리지 않게 한다. */
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.scroller:focus-visible {
  outline: 2px solid var(--color-brand-focus);
  outline-offset: -2px;
}
.content {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 16px;
}
.state {
  padding: 16px 8px;
  text-align: center;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.state button,
.older button {
  min-height: 44px;
  padding: 0 12px;
  color: var(--color-brand);
  font-size: 14px;
  font-weight: 700;
}
.older {
  text-align: center;
  font-size: 13px;
  color: var(--color-danger);
}
.welcome {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 4px 0;
}
.welcome h2 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.7px;
}
.welcome p {
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-body);
}
.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.quick button {
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid var(--color-brand-tint);
  border-radius: 22px;
  background: var(--color-surface);
  color: var(--color-brand-strong);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  text-align: left;
}
.quick button[aria-disabled='true'] {
  opacity: 0.5;
}
.bottom {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px calc(8px + var(--safe-bottom));
  border-top: 1px solid var(--color-line);
}
.blocked,
.elsewhere {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 12px;
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 13px;
  line-height: 1.5;
}
.elsewhere {
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.blocked span,
.elsewhere span {
  flex: 1;
}
.blocked button,
.elsewhere button {
  flex: none;
  min-height: 40px;
  padding: 0 8px;
  font-weight: 700;
}
.caution {
  font-size: 11px;
  text-align: center;
  color: var(--color-text-muted);
}

/* 키보드가 올라왔거나 아주 낮은 화면: 고정 영역을 줄여 대화를 더 보여 준다 */
.compact :deep(.sub-header) {
  height: 44px;
}
.compact .context {
  padding-bottom: 0;
}
.compact .trip {
  min-height: 32px;
}
.compact .caution {
  display: none;
}
.compact .bottom {
  padding: 6px 12px;
}
.compact .bottom :deep(textarea) {
  max-height: 66px;
}
.compact .content {
  padding: 10px 16px;
}
</style>
