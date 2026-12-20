<script setup>
import { computed } from 'vue'
import ChatPlaceCard from './ChatPlaceCard.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import { noticeTexts, seoulTimeText } from '../labels'

/** 질문 하나와 답. 서버가 준 글은 모두 일반 텍스트로만 그린다(계약 D42). */
const props = defineProps({
  /** 계약 `ChatMessage` */
  message: { type: Object, required: true },
  /** 관광지 ID로 담기 상태를 구한다 */
  placeState: { type: Function, required: true },
})
const emit = defineEmits(['add'])

const notices = computed(() => noticeTexts(props.message.notices))
/** 카드가 있으면 답의 출처에 없더라도 관광정보 출처를 표시한다(D15). */
const needsTourApiCredit = computed(
  () =>
    props.message.places.length > 0 &&
    !props.message.sources.some((/** @type {any} */ source) => source.code === 'KTO_TOURAPI'),
)
</script>

<template>
  <div class="exchange">
    <p class="question"><span class="sr-only">내 질문: </span>{{ message.question }}</p>
    <div class="answer">
      <p class="bubble"><span class="sr-only">도우미 답: </span>{{ message.answer }}</p>
      <ul v-if="notices.length" class="notices">
        <li v-for="text in notices" :key="text">{{ text }}</li>
      </ul>
      <ul v-if="message.places.length" class="places" aria-label="추천 장소">
        <li v-for="card in message.places" :key="card.attractionId">
          <ChatPlaceCard
            :card="card"
            :save-state="placeState(card.attractionId).state"
            :error="placeState(card.attractionId).error"
            @add="emit('add', card)"
          />
        </li>
      </ul>
      <div v-if="message.sources.length || needsTourApiCredit" class="sources">
        <p v-for="source in message.sources" :key="source.label">
          {{ source.label }}<template v-if="seoulTimeText(source.issuedAt)"> · {{ seoulTimeText(source.issuedAt) }} 발표</template>
        </p>
        <TourApiAttribution v-if="needsTourApiCredit" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.exchange,
.answer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.exchange {
  gap: 12px;
}
.question,
.bubble {
  max-width: 88%;
  padding: 11px 14px;
  border-radius: 18px;
  font-size: 15px;
  line-height: 1.6;
  white-space: pre-wrap;
}
.question {
  align-self: flex-end;
  border-bottom-right-radius: 6px;
  background: var(--color-brand);
  color: #fff;
}
.bubble {
  align-self: flex-start;
  max-width: 100%;
  border-bottom-left-radius: 6px;
  background: var(--color-surface);
}
.notices,
.places {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.notices li {
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 13px;
  line-height: 1.5;
}
.sources {
  padding: 0 4px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--color-text-muted);
}
</style>
