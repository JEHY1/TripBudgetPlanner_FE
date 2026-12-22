<script setup>
import { computed } from 'vue'
import { expiryText, periodText } from '../labels'

/** 누가 어떤 여행에 초대했는지. 앱 초대와 링크 초대가 함께 쓴다. */
const props = defineProps({
  /** 초대한 사람이 탈퇴했으면 null */
  inviterNickname: { type: String, default: null },
  /** @type {import('vue').PropType<import('../api').InvitedTrip>} */
  trip: { type: Object, required: true },
  expiresAt: { type: String, required: true },
})
const period = computed(() => periodText(props.trip))
</script>

<template>
  <section class="card summary">
    <p class="inviter"><template v-if="inviterNickname"><b>{{ inviterNickname }}</b> 님이 초대했어요</template><template v-else>여행에 초대받았어요</template></p>
    <h1>{{ trip.name }}</h1>
    <p class="period">{{ period }}</p>
    <p class="expiry">{{ expiryText(expiresAt) }} 참여할 수 있어요</p>
  </section>
  <section class="card notice">
    <h2>참여하기 전에 확인해 주세요</h2>
    <ul>
      <li>지출, 장소, 예산을 함께 보고 고칠 수 있어요.</li>
      <li>내가 올린 영수증 사진은 함께하는 사람 모두에게 보여요.</li>
      <li>내 닉네임과 일부를 가린 아이디가 함께하는 사람에게 보여요.</li>
    </ul>
  </section>
</template>

<style scoped>
.summary {
  padding: 24px 20px;
  display: grid;
  gap: 6px;
  text-align: center;
}
.inviter {
  font-size: 14px;
  color: var(--color-text-sub);
  overflow-wrap: anywhere;
}
h1 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.6px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.period {
  font-size: 15px;
}
.expiry {
  font-size: 13px;
  color: var(--color-text-muted);
}
.notice {
  padding: 18px 20px;
}
h2 {
  font-size: 15px;
}
ul {
  display: grid;
  gap: 6px;
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-sub);
}
</style>
