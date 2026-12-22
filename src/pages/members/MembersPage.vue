<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import MemberList from './components/MemberList.vue'
import { sharingErrorText } from '@/domains/sharing/errors'
import { useMemberStore } from '@/domains/sharing/stores/memberStore'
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

/** 확인을 받는 중인 동작. `member`가 있으면 내보내기, 없으면 나가기다. */
const asking = ref(/** @type {{ member: import('@/domains/sharing/api').TripMember | null } | null} */ (null))
const pending = ref(false)
const actionError = ref(/** @type {string | null} */ (null))

const sheet = computed(() => {
  if (!asking.value) return null
  const { member } = asking.value
  return member
    ? {
        title: `${member.nickname} 님을 내보낼까요?`,
        lines: [
          '내보내면 이 여행을 더는 볼 수 없어요.',
          '기록한 지출과 담은 장소, 확정한 영수증은 여행에 남아요. 아직 확정하지 않은 영수증은 지워져요.',
        ],
        confirm: '내보내기',
      }
    : {
        title: '이 여행에서 나갈까요?',
        lines: [
          '내가 기록한 지출과 담은 장소, 확정한 영수증은 여행에 남아요.',
          '이 여행의 내 알림과 챗봇 대화, 아직 확정하지 않은 내 영수증은 지워지고 되돌릴 수 없어요.',
          '다시 함께하려면 만든 사람이 새로 초대해야 해요.',
        ],
        confirm: '나가기',
      }
})

/** @param {import('@/domains/sharing/api').TripMember | null} member */
function ask(member) {
  actionError.value = null
  asking.value = { member }
}

async function confirm() {
  if (pending.value || !asking.value) return
  const { member } = asking.value
  pending.value = true
  actionError.value = null
  try {
    if (member) {
      await memberStore.remove(member.userId)
      toast.show(`${member.nickname} 님을 내보냈어요.`)
      asking.value = null
    } else {
      const name = trip.value?.name
      await memberStore.leave(tripId)
      asking.value = null
      toast.show(`‘${name}’ 여행에서 나왔어요.`)
      await router.replace(tripStore.trips.length ? { name: 'home' } : { name: 'new-trip' })
    }
  } catch (error) {
    actionError.value = sharingErrorText(
      error,
      member ? '내보내지 못했어요. 다시 시도해 주세요.' : '여행에서 나가지 못했어요. 다시 시도해 주세요.',
    )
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
      <MemberList v-else :members="members" :max-members="maxMembers" :can-remove="owner" @remove="ask" />

      <section class="card guide">
        <h2>함께 쓰는 여행이에요</h2>
        <ul>
          <li>지출, 장소, 예산은 모두 함께 보고 고칠 수 있어요.</li>
          <li>영수증 사진도 함께하는 사람 모두에게 보여요. 사진 삭제와 취소는 올린 사람과 만든 사람만 할 수 있어요.</li>
          <li>여행 이름과 기간 변경, 결산, 삭제는 만든 사람만 할 수 있어요.</li>
          <li>챗봇 대화는 나만 볼 수 있어요.</li>
        </ul>
      </section>

      <button v-if="trip && !owner" type="button" class="leave" @click="ask(null)">여행에서 나가기</button>
    </main>

    <ConfirmSheet
      v-if="sheet"
      :title="sheet.title"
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
