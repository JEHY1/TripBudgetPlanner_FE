<script setup>
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import TransportSection from './components/TransportSection.vue'

/** 여행 비용 비교 화면. 지금은 교통비만 다룬다. */
const router = useRouter()
const { trip } = storeToRefs(useTripStore())

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="교통비 비교" @back="goBack" />
    <!-- 여행이 바뀌면 그 여행의 날짜와 예산으로 다시 시작한다 -->
    <TransportSection v-if="trip.id" :key="trip.id" :trip="trip" />
  </FullScreenLayout>
</template>
