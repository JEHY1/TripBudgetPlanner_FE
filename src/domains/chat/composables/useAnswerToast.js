import { watch } from 'vue'
import { useRoute } from 'vue-router'
import { useToast } from '@/shared/composables/useToast'
import { useChatStore } from '../stores/chatStore'

/**
 * 답을 기다리다 다른 여행이나 화면으로 옮긴 사용자에게 답이 도착했다고 알린다.
 * 챗봇에서 보고 있는 대화의 답은 바로 보이므로 알리지 않는다. 앱에서 한 번만 쓴다.
 */
export function useAnswerToast() {
  const route = useRoute()
  const chat = useChatStore()
  const toast = useToast()
  watch(
    () => chat.lastAnswer,
    (answer) => {
      if (!answer || (answer.here && route.name === 'chat')) return
      toast.show(`‘${chat.threadName(answer.tripId)}’ 대화에 여행 도우미 답이 도착했어요.`, 4000)
    },
  )
}
