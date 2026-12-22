<script setup>
defineProps({
  /** @type {import('vue').PropType<import('@/domains/sharing/api').TripMember[]>} */
  members: { type: Array, required: true },
  maxMembers: { type: Number, required: true },
  /** 만든 사람이면 다른 멤버를 내보낼 수 있다 */
  canRemove: { type: Boolean, default: false },
})
const emit = defineEmits(['remove'])
</script>

<template>
  <section class="card members">
    <h2>
      멤버 <span>{{ members.length }}/{{ maxMembers }}명</span>
    </h2>
    <ul>
      <li v-for="member in members" :key="member.userId">
        <span class="avatar" aria-hidden="true">{{ [...member.nickname][0] }}</span>
        <span class="text">
          <b>{{ member.nickname }}</b>
          <small>{{ member.loginIdMasked }}</small>
        </span>
        <span v-if="member.me" class="chip me">나</span>
        <span v-if="member.role === 'OWNER'" class="chip">만든 사람</span>
        <button
          v-else-if="canRemove && !member.me"
          type="button"
          :aria-label="`${member.nickname}(${member.loginIdMasked}) 내보내기`"
          @click="emit('remove', member)"
        >
          내보내기
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.members {
  padding: 18px 8px 8px 20px;
}
h2 {
  font-size: 15px;
}
h2 span {
  margin-left: 4px;
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-muted);
}
ul {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}
li {
  min-height: 60px;
  padding: 8px 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
li > .chip:last-child {
  margin-right: 12px;
}
.avatar {
  flex: none;
  width: 36px;
  height: 36px;
  margin-right: 4px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-weight: 700;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.text b {
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.text small {
  font-size: 12px;
  color: var(--color-text-muted);
}
.chip {
  flex: none;
  padding: 4px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-size: 12px;
  font-weight: 700;
}
.chip.me {
  background: var(--color-bg);
  color: var(--color-text-sub);
}
button {
  flex: none;
  min-height: 44px;
  padding: 0 12px;
  color: var(--color-danger);
  font-size: 13px;
  font-weight: 700;
}
</style>
