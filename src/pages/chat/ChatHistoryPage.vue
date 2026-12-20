<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { chatLoadErrorText } from '@/domains/chat/errors'
import { seoulTimeText } from '@/domains/chat/labels'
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
  conversations,
  conversationsCursor: cursor,
  conversationsLoading: loading,
  conversationsLoaded: loaded,
  conversationsError: loadError,
  pending,
} = storeToRefs(chat)
const toast = useToast()

onMounted(() => {
  if (!auth.user) return
  chat.enter(auth.user.id)
  void chat.loadConversations()
})

const retentionDays = computed(() => status.value?.retentionDays ?? 30)

/** 대화가 기준으로 삼은 여행 이름. 지운 여행이면 없다. @param {any} conversation */
function tripName(conversation) {
  return tripStore.trips.find((trip) => trip.id === conversation.tripId)?.name
}

/** 대화 화면에서 왔으면 그 화면으로 되돌아가 방문 기록을 늘리지 않는다. */
function backToChat() {
  if (window.history.state?.back === '/chat') router.back()
  else void router.replace('/chat')
}
/** @param {any} conversation */
function open(conversation) {
  void chat.openConversation(conversation)
  backToChat()
}

/* ---------- 삭제 ---------- */

/** 지우려는 대화. `'all'`이면 모두 지운다. */
const target = ref(/** @type {any} */ (null))
const deleting = ref(false)
const deleteError = ref(/** @type {string | null} */ (null))
const list = ref(/** @type {HTMLElement | null} */ (null))

/** 지우면 답을 받지 못하게 되는 질문이 있는지 */
const cancelsQuestion = computed(() => {
  const asked = pending.value?.body.conversationId
  return !!asked && (target.value === 'all' || asked === target.value?.id)
})
/** 모두 지워도 남는, 새 대화의 첫 질문이 있는지 */
const keepsQuestion = computed(() => target.value === 'all' && !!pending.value && !pending.value.body.conversationId)

/** @param {any} next */
function askDelete(next) {
  deleteError.value = null
  target.value = next
}
async function confirmDelete() {
  if (deleting.value) return
  deleting.value = true
  deleteError.value = null
  try {
    if (target.value === 'all') await chat.removeAllConversations()
    else await chat.removeConversation(target.value.id)
    toast.show(target.value === 'all' ? '지난 대화를 모두 지웠어요.' : '대화를 지웠어요.')
    target.value = null
    // 누른 삭제 버튼이 사라지므로 초점을 목록으로 옮긴다.
    await nextTick()
    list.value?.focus({ preventScroll: true })
  } catch (error) {
    deleteError.value = chatLoadErrorText(error, '대화를 지우지 못했어요.')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="지난 대화" @back="backToChat">
      <button v-if="conversations.length" type="button" class="clear" @click="askDelete('all')">모두 지우기</button>
    </SubPageHeader>

    <div ref="list" class="list" tabindex="-1" role="region" aria-label="지난 대화 목록">
      <p class="note">마지막 메시지 뒤 {{ retentionDays }}일이 지나면 저절로 지워져요.</p>

      <p v-if="statusState === 'unsupported'" class="state" role="status">
        여행 도우미는 아직 준비 중이에요. 조금만 기다려 주세요.
      </p>
      <div v-else-if="loadError && !conversations.length" class="state" role="alert">
        <p>{{ loadError }}</p>
        <button type="button" @click="chat.loadConversations()">다시 시도</button>
      </div>
      <p v-else-if="loading && !conversations.length" class="state" role="status">지난 대화를 불러오는 중이에요…</p>
      <div v-else-if="loaded && !conversations.length" class="state">
        <p>아직 나눈 대화가 없어요.</p>
        <button type="button" @click="backToChat">물어보러 가기</button>
      </div>

      <ul v-if="conversations.length">
        <li v-for="item in conversations" :key="item.id">
          <button type="button" class="open" @click="open(item)">
            <b>{{ item.title }}</b>
            <small>{{ seoulTimeText(item.lastMessageAt) }}<template v-if="tripName(item)"> · {{ tripName(item) }}</template></small>
          </button>
          <button type="button" class="remove" :aria-label="`${item.title} 대화 지우기`" @click="askDelete(item)">
            <AppIcon name="trash" :size="20" />
          </button>
        </li>
      </ul>
      <p v-if="loadError && conversations.length" class="error" role="alert">{{ loadError }}</p>
      <button
        v-if="cursor && conversations.length"
        type="button"
        class="more"
        :aria-disabled="loading"
        @click="chat.loadConversations(true)"
      >
        {{ loading ? '불러오는 중이에요…' : '더 보기' }}
      </button>
    </div>

    <ConfirmSheet
      v-if="target"
      :title="target === 'all' ? '지난 대화를 모두 지울까요?' : '이 대화를 지울까요?'"
      subtitle="지운 대화는 되돌릴 수 없어요."
      :confirm-label="deleting ? '지우는 중이에요…' : target === 'all' ? '모두 지우기' : '지우기'"
      :pending="deleting"
      :error="deleteError"
      @confirm="confirmDelete"
      @close="target = null"
    >
      <p v-if="target !== 'all'" class="target">{{ target.title }}</p>
      <p>오늘 쓴 질문 횟수는 돌아오지 않아요. 여행에 담은 장소는 그대로 있어요.</p>
      <p v-if="cancelsQuestion">이 대화에서 기다리는 질문의 답도 받을 수 없어요.</p>
      <p v-if="keepsQuestion">지금 답을 기다리는 새 질문은 지워지지 않고 새 대화로 남을 수 있어요.</p>
    </ConfirmSheet>
  </FullScreenLayout>
</template>

<style scoped>
.clear {
  min-height: 44px;
  margin-left: auto;
  padding: 0 10px;
  color: var(--color-danger);
  font-size: 14px;
  font-weight: 700;
}
.list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px calc(24px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 10px;
  outline: none;
}
.note {
  padding: 0 4px;
  font-size: 13px;
  color: var(--color-text-muted);
}
.state {
  padding: 32px 8px;
  text-align: center;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.state button,
.more {
  min-height: 44px;
  padding: 0 12px;
  color: var(--color-brand);
  font-size: 14px;
  font-weight: 700;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
li {
  display: flex;
  align-items: center;
  border-radius: var(--radius-item);
  background: var(--color-surface);
}
.open {
  flex: 1;
  min-width: 0;
  min-height: 64px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  padding: 12px 4px 12px 16px;
  text-align: left;
}
.open b {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.45;
}
.open small {
  font-size: 12px;
  color: var(--color-text-muted);
}
.remove {
  flex: none;
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  color: var(--color-text-muted);
}
.error {
  font-size: 13px;
  color: var(--color-danger);
}
.target {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-bg);
}
</style>
