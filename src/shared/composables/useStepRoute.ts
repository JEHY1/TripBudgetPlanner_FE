import { computed, ref } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter, type LocationQuery, type RouteLocationRaw } from 'vue-router'

/**
 * 화면을 새로 그릴지 정하는 키. 단계(`step`)만 바뀌면 같은 화면이므로 입력값을 유지한다.
 */
export function pageKeyOf(route: { path: string; query: LocationQuery }) {
  const { step: _step, ...query } = route.query
  return `${route.path}?${JSON.stringify(query)}`
}

/**
 * 단계형 입력의 현재 단계를 주소(`?step=`)에 남겨, 브라우저 뒤로 가기가 이전 단계로 가게 한다.
 * 첫 단계(`base`)에서는 `step`을 쓰지 않는다. 첫 단계에서 몇 칸 들어왔는지는 `history.state`에
 * 남겨 새로고침이나 다시 로그인한 뒤에도 첫 단계로 정확히 돌아간다.
 */
export function useStepRoute(options: {
  base: number
  last: () => number
  /** 앞 단계를 채우지 않아 들어갈 수 없는 단계면 false */
  canEnter: (step: number) => boolean
  /** 앞으로 가기를 막았을 때 부른다 */
  onBlocked?: () => void
}) {
  const { base } = options
  const route = useRoute()
  const router = useRouter()
  /** 저장을 마치고 화면을 떠나는 동안 고정해 두는 단계 */
  const held = ref<number | null>(null)

  function stepOf(query: LocationQuery) {
    const value = Number(query.step)
    return Number.isInteger(value) && value >= 1 && value <= options.last() ? value : base
  }
  const distance = (step: number) => Math.abs(step - base)

  const step = computed(() => held.value ?? stepOf(route.query))
  const finishing = computed(() => held.value !== null)

  function locationOf(target: number) {
    return { path: route.path, query: { ...route.query, step: target === base ? undefined : String(target) } }
  }
  function depth(): number {
    return stepOf(route.query) === base ? 0 : (window.history.state?.stepDepth ?? 0)
  }

  /** 단계를 옮긴다. 첫 단계 쪽이면 지나온 기록으로 되돌아가고, 아니면 기록을 하나 쌓는다. */
  function goTo(target: number) {
    const back = distance(step.value) - distance(target)
    if (back > 0) {
      if (depth() >= back) router.go(-back)
      else void router.replace({ ...locationOf(target), state: { stepDepth: 0 } })
    } else if (target !== step.value) {
      void router.push({ ...locationOf(target), state: { stepDepth: depth() + 1 } })
    }
  }

  /** 새로고침 등으로 앞 단계 내용이 없으면 첫 단계로 보낸다. 작성 내용을 복원한 뒤 부른다. */
  function ensureEnterable() {
    if (step.value === base || options.canEnter(step.value)) return
    if (depth() > 0) router.go(-depth())
    else void router.replace({ ...locationOf(base), state: { stepDepth: 0 } })
  }

  /** 저장을 마치고 떠난다. 뒤로 가기로 빈 입력 화면이 나오지 않게 지나온 단계를 걷어 낸 뒤 바꾼다. */
  async function finish(to: RouteLocationRaw) {
    const back = depth()
    held.value = step.value
    try {
      if (back > 0) {
        await new Promise<void>((resolve) => {
          const stop = router.afterEach(() => {
            stop()
            resolve()
          })
          router.go(-back)
        })
      }
      await router.replace(to)
    } finally {
      held.value = null
    }
  }

  onBeforeRouteUpdate((to, from) => {
    if (held.value !== null || pageKeyOf(to) !== pageKeyOf(from)) return true
    const target = stepOf(to.query)
    if (distance(target) <= distance(stepOf(from.query)) || options.canEnter(target)) return true
    options.onBlocked?.()
    return false
  })

  return { step, finishing, goTo, ensureEnterable, finish }
}
