<script setup>
import { computed } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import PlaceThumb from '@/domains/place/components/PlaceThumb.vue'
import { festivalInfo } from '../labels'

const props = defineProps({
  /** 계약 `ChatPlaceCard` */
  card: { type: Object, required: true },
  /** @type {import('vue').PropType<'ready' | 'saving' | 'saved' | 'completed'>} */
  saveState: { type: String, required: true },
  error: { type: String, default: null },
})
const emit = defineEmits(['add'])

const festival = computed(() => festivalInfo(/** @type {any} */ (props.card)))
const SAVE_LABEL = { ready: '담기', saving: '담는 중…', saved: '담겨 있어요', completed: '담을 수 없어요' }

/** 초점을 잃지 않게 버튼은 그대로 두고, 담을 수 있을 때만 알린다. */
function add() {
  if (props.saveState === 'ready') emit('add')
}
</script>

<template>
  <article class="card">
    <span class="thumb"><PlaceThumb :src="card.imageUrl" :alt="`${card.name} 사진`" /></span>
    <div class="info">
      <small class="type">{{ card.typeName ?? '관광지' }} · {{ card.regionName }}</small>
      <b class="name">{{ card.name }}</b>
      <p v-if="festival" class="festival" :class="card.eventStatus?.toLowerCase()">
        <span v-if="festival.status" class="status">{{ festival.status }}</span>
        {{ festival.period }}
      </p>
      <p v-if="card.address" class="address">{{ card.address }}</p>
    </div>
    <p v-if="card.reason" class="reason">{{ card.reason }}</p>
    <button
      type="button"
      class="add"
      :class="saveState"
      :aria-disabled="saveState !== 'ready'"
      :aria-label="`${card.name} ${SAVE_LABEL[saveState]}`"
      @click="add"
    >
      <AppIcon v-if="saveState === 'ready' || saveState === 'saved'" :name="saveState === 'saved' ? 'check' : 'plus'" :size="18" :stroke-width="2.2" />
      {{ SAVE_LABEL[saveState] }}
    </button>
    <p v-if="saveState === 'completed'" class="note">결산이 끝난 여행에는 장소를 담을 수 없어요.</p>
    <p v-if="error" class="note error" role="alert">{{ error }}</p>
  </article>
</template>

<style scoped>
.card {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  gap: 10px 12px;
  padding: 12px;
  border-radius: var(--radius-item);
  background: var(--color-surface);
}
.thumb {
  position: relative;
  width: 84px;
  height: 84px;
  border-radius: 14px;
  overflow: hidden;
}
.info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.type {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-brand);
}
.name {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.4px;
}
.festival {
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-sub);
}
.status {
  display: inline-block;
  margin-right: 4px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-weight: 700;
}
.ended .status {
  background: var(--color-track);
  color: var(--color-text-body);
}
.unknown .status {
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
}
.address {
  font-size: 12px;
  line-height: 1.45;
  color: var(--color-text-muted);
}
.reason,
.add,
.note {
  grid-column: 1 / -1;
}
.reason {
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-body);
  white-space: pre-wrap;
}
.add {
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
.add.saved {
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.add.saving,
.add.completed {
  background: var(--color-track);
  color: var(--color-text-muted);
}
.add[aria-disabled='true'] {
  cursor: default;
}
.note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-muted);
}
.note.error {
  color: var(--color-danger);
}
</style>
