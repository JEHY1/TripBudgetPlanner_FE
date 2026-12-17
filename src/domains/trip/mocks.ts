import type { TripWorkspace } from './stores/tripStore'

/** 시연용 기본 데이터 — 시안의 "경주 1박 2일 여행" 상태를 재현 */
export function createSeedWorkspaces(): TripWorkspace[] {
  return [
    {
      trip: {
        id: 'trip-gyeongju',
        name: '경주 1박 2일 여행',
        regionId: null,
        region: '경주',
        startDate: '2026-11-24',
        endDate: '2026-11-25',
        budget: 300_000,
        initialBudget: 300_000,
        status: 'ONGOING',
        completedAt: null,
        version: 0,
        completed: false,
        heroImage: '/images/hero.jpg',
      },
      places: [
        { id: 'p-bulguksa', attractionId: 'bulguksa', name: '불국사', address: '경상북도 경주시 불국로 385', imageUrl: '/images/places/bulguksa.jpg', plannedCost: 20_000, visitedOn: '2026-11-24' },
        { id: 'p-hwangnidan', attractionId: 'hwangnidan', name: '황리단길', address: '경북 경주시 포석로 1080', imageUrl: '/images/places/hwangnidan.jpg', plannedCost: 80_000, visitedOn: '2026-11-24' },
        { id: 'p-donggung', attractionId: 'donggung', name: '동궁과 월지', address: '경북 경주시 원화로 102', imageUrl: '/images/places/donggung.jpg', plannedCost: 15_000, visitedOn: null },
      ],
      removedPlaces: [],
      commonPlans: { transport: 60_000, lodging: 100_000, etc: 5_000 },
      expenses: [
        { id: 'e1', amount: 15_000, category: 'admission', attractionId: 'bulguksa', date: '2026-11-24', memo: '입장료 2인', createdAt: 1 },
        { id: 'e2', amount: 70_000, category: 'food', attractionId: 'hwangnidan', date: '2026-11-24', memo: '한정식 점심', createdAt: 2 },
        { id: 'e3', amount: 10_000, category: 'admission', attractionId: 'donggung', date: '2026-11-24', memo: '야경 입장', createdAt: 3 },
        { id: 'e4', amount: 110_000, category: 'lodging', attractionId: null, date: '2026-11-24', memo: '한옥 스테이', createdAt: 4 },
        { id: 'e5', amount: 20_000, category: 'etc', attractionId: null, date: '2026-11-25', memo: '', createdAt: 5 },
        { id: 'e6', amount: 65_000, category: 'transport', attractionId: null, date: '2026-11-25', memo: '', createdAt: 6 },
        { id: 'e7', amount: 30_000, category: 'shopping', attractionId: 'hwangnidan', date: '2026-11-25', memo: '', createdAt: 7 },
      ],
    },
    {
      trip: {
        id: 'trip-gangneung',
        name: '강릉 바다 여행',
        regionId: null,
        region: '강릉',
        startDate: '2026-12-19',
        endDate: '2026-12-21',
        budget: null,
        initialBudget: null,
        status: 'PLANNING',
        completedAt: null,
        version: 0,
        completed: false,
        heroImage: null,
      },
      places: [],
      removedPlaces: [],
      commonPlans: { transport: 0, lodging: 0, etc: 0 },
      expenses: [],
    },
  ]
}
