<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import InviteByIdSheet from './components/InviteByIdSheet.vue'
import InviteLinkSheet from './components/InviteLinkSheet.vue'
import MemberList from './components/MemberList.vue'
import SentInvitationList from './components/SentInvitationList.vue'
import { sharingErrorText } from '@/domains/sharing/errors'
import { useMemberStore } from '@/domains/sharing/stores/memberStore'
import { useSentInvitationStore } from '@/domains/sharing/stores/sentInvitationStore'
import { useSharingStore } from '@/domains/sharing/stores/sharingStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripOwner } from '@/domains/trip/types'
import { useToast } from '@/shared/composables/useToast'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const tripStore = useTripStore()
const memberStore = useMemberStore()
const { members, maxMembers, loading, loaded, failed } = storeToRefs(memberStore)

/** 이 화면을 연 여행. 그 사이 다른 여행으로 바뀌어도 그 여행의 사람을 건드리지 않는다. */
const tripId = String(route.params.tripId)
const trip = computed(() => tripStore.trips.find((item) => item.id === tripId))
const owner = computed(() => !!trip.value && isTripOwner(trip.value))

onMounted(() => void memberStore.load(tripId))

/* ---------- 초대(만든 사람만) ---------- */

const sharing = useSharingStore()
const sentStore = useSentInvitationStore()
const inviting = ref(/** @type {'id' | 'link' | null} */ (null))
/** 함께하기를 꺼도 보낸 초대는 보고 취소할 수 있다. */
const managesInvitations = computed(() => owner.value && sharing.supported)
/** 멤버와 답을 기다리는 초대를 더한 인원이 찼다. */
const full = computed(() => loaded.value && members.value.length + sentStore.items.length >= maxMembers.value)

onMounted(() => void sharing.ensure())
watch(managesInvitations, (manages) => manages && void sentStore.load(tripId), { immediate: true })

/** @param {string} nickname */
function onSent(nickname) {
  inviting.value = null
  toast.show(`${nickname} 님에게 초대를 보냈어요.`)
}

/**
 * 확인을 받는 중인 동작
 * @typedef {{ kind: 'leave' }
 *   | { kind: 'remove', member: import('@/domains/sharing/api').TripMember }
 *   | { kind: 'cancel', invitation: import('@/domains/sharing/api').SentInvitation }} Asking
 */
const asking = ref(/** @type {Asking | null} */ (null))
const pending = ref(false)
const actionError = ref(/** @type {string | null} */ (null))

/** 동작별 확인 문구, 실행, 실패 안내 */
const sheet = computed(() => {
  const target = asking.value
  if (target?.kind === 'remove') {
    const { member } = target
    return {
      title: `${member.nickname} 님을 내보낼까요?`,
      lines: [
        '내보내면 이 여행을 더는 볼 수 없어요.',
        '기록한 지출과 담은 장소, 확정한 영수증은 여행에 남아요. 아직 확정하지 않은 영수증은 지워져요.',
      ],
      confirm: '내보내기',
      close: '취소',
      failed: '내보내지 못했어요. 다시 시도해 주세요.',
      async run() {
        await memberStore.remove(member.userId)
        toast.show(`${member.nickname} 님을 내보냈어요.`)
      },
    }
  }
  if (target?.kind === 'cancel') {
    const { invitation } = target
    return {
      title: '초대를 취소할까요?',
      lines: [
        invitation.invitee
          ? `${invitation.invitee.nickname} 님은 이 초대로 참여할 수 없게 돼요.`
          : '이 링크를 받은 사람은 더는 참여할 수 없게 돼요.',
      ],
      confirm: '초대 취소하기',
      close: '돌아가기',
      failed: '초대를 취소하지 못했어요. 다시 시도해 주세요.',
      async run() {
        await sentStore.cancel(invitation.id)
        toast.show('초대를 취소했어요.')
      },
    }
  }
  if (target?.kind === 'leave') {
    return {
      title: '이 여행에서 나갈까요?',
      lines: [
        '내가 기록한 지출과 담은 장소, 확정한 영수증은 여행에 남아요.',
        '이 여행의 내 알림과 챗봇 대화, 아직 확정하지 않은 내 영수증은 지워지고 되돌릴 수 없어요.',
        '다시 함께하려면 만든 사람이 새로 초대해야 해요.',
      ],
      confirm: '나가기',
      close: '취소',
      failed: '여행에서 나가지 못했어요. 다시 시도해 주세요.',
      async run() {
        const name = trip.value?.name
        await memberStore.leave(tripId)
        toast.show(`‘${name}’ 여행에서 나왔어요.`)
        await router.replace(tripStore.trips.length ? { name: 'home' } : { name: 'new-trip' })
      },
    }
  }
  return null
})

/** @param {Asking} target */
function ask(target) {
  actionError.value = null
  asking.value = target
}

async function confirm() {
  const target = sheet.value
  if (pending.value || !target) return
  pending.value = true
  actionError.value = null
  try {
    await target.run()
    asking.value = null
  } catch (error) {
    actionError.value = sharingErrorText(error, target.failed)
  } finally {
    pending.value = false
  }
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="함께하는 사람" @back="goBack" />
    <main class="content no-scrollbar">
      <p v-if="trip" class="trip-name">{{ trip.name }}</p>

      <div v-if="failed && !loaded" class="card state" role="alert">
        <span>함께하는 사람을 불러오지 못했어요.</span>
        <button type="button" :disabled="loading" @click="memberStore.load(tripId)">다시 시도</button>
      </div>
      <p v-else-if="!loaded" class="card state" role="status">불러오는 중이에요…</p>
      <MemberList v-else :members="members" :max-members="maxMembers" :can-remove="owner" @remove="ask({ kind: 'remove', member: $event })" />

      <section v-if="owner && sharing.available" class="card invite">
        <h2>함께할 사람 초대하기</h2>
        <p class="invite-note">초대는 {{ sharing.invitationValidDays }}일 동안 쓸 수 있어요. 참여한 사람은 이 여행의 <b>영수증 사진</b>도 모두 볼 수 있어요.</p>
        <p v-if="full" class="invite-note" role="status">{{ maxMembers }}명이 모두 찼어요. 답을 기다리는 초대도 인원에 포함돼요.</p>
        <button type="button" :disabled="full" @click="inviting = 'id'">아이디로 초대</button>
        <button type="button" class="sub" :disabled="full" @click="inviting = 'link'">초대 링크 만들기</button>
        <p class="invite-note">아직 가입하지 않은 사람은 링크로 초대해 주세요.</p>
      </section>
      <SentInvitationList
        v-if="managesInvitations && (sharing.available || sentStore.items.length > 0)"
        :items="sentStore.items"
        :loading="sentStore.loading"
        :loaded="sentStore.loaded"
        :failed="sentStore.failed"
        @cancel="ask({ kind: 'cancel', invitation: $event })"
        @retry="sentStore.load(tripId)"
      />

      <section class="card guide">
        <h2>함께 쓰는 여행에서는</h2>
        <ul>
          <li>지출, 장소, 예산은 모두 함께 보고 고칠 수 있어요.</li>
          <li>영수증 사진도 함께하는 사람 모두에게 보여요. 사진 삭제와 취소는 올린 사람과 만든 사람만 할 수 있어요.</li>
          <li>여행 이름과 기간 변경, 결산, 삭제는 만든 사람만 할 수 있어요.</li>
          <li>챗봇 대화는 나만 볼 수 있어요.</li>
        </ul>
      </section>

      <button v-if="trip && !owner" type="button" class="leave" @click="ask({ kind: 'leave' })">여행에서 나가기</button>
    </main>

    <InviteByIdSheet v-if="inviting === 'id' && owner" :trip-id="tripId" @close="inviting = null" @sent="onSent" />
    <InviteLinkSheet
      v-if="inviting === 'link' && owner && trip"
      :trip-id="tripId"
      :trip-name="trip.name"
      :valid-days="sharing.invitationValidDays"
      @close="inviting = null"
    />
    <ConfirmSheet
      v-if="sheet"
      :title="sheet.title"
      :cancel-label="sheet.close"
      :confirm-label="pending ? '처리하고 있어요…' : sheet.confirm"
      :pending="pending"
      :error="actionError"
      @confirm="confirm"
      @close="asking = null"
    >
      <p v-for="line in sheet.lines" :key="line">{{ line }}</p>
    </ConfirmSheet>
  </FullScreenLayout>
</template>

<style scoped>
.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px calc(24px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.content > * {
  flex-shrink: 0;
}
.trip-name {
  padding: 0 4px;
  font-size: 14px;
  color: var(--color-text-muted);
}
.state {
  padding: 24px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 14px;
  color: var(--color-text-muted);
}
.state button {
  flex: none;
  min-height: 44px;
  padding: 0 10px;
  font-weight: 700;
  color: var(--color-brand);
}
.invite {
  padding: 18px 20px 20px;
  display: grid;
  gap: 8px;
}
.invite h2 {
  font-size: 15px;
}
.invite-note {
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-sub);
}
.invite button {
  min-height: 48px;
  margin-top: 4px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-size: 15px;
  font-weight: 700;
}
.invite .sub {
  margin-top: 0;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.invite button:disabled {
  opacity: 0.5;
}
.guide {
  padding: 18px 20px;
}
.guide h2 {
  font-size: 15px;
}
.guide ul {
  display: grid;
  gap: 6px;
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-sub);
}
.leave {
  min-height: 48px;
  border-radius: var(--radius-btn);
  color: var(--color-danger);
  font-size: 14px;
  font-weight: 700;
}
</style>
