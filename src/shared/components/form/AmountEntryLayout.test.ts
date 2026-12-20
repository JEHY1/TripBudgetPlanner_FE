// @vitest-environment jsdom
import { createApp, h } from 'vue'
import { expect, it } from 'vitest'
import AmountEntryLayout from './AmountEntryLayout.vue'

it('금액은 스크롤 영역 안, 숫자판과 하단 버튼은 밖에 두고 누른 키를 알린다', () => {
  const root = document.createElement('div')
  const pressed: string[] = []
  const app = createApp({
    render: () =>
      h(
        AmountEntryLayout,
        { onPress: (key: string) => pressed.push(key) },
        { default: () => h('div', { class: 'amount' }, '0원'), footer: () => h('button', { class: 'next' }, '다음') },
      ),
  })
  app.mount(root)
  const content = root.querySelector('.content')!
  expect(content.querySelector('.amount')).not.toBeNull()
  expect(content.querySelector('.key, .next')).toBeNull()
  const keys = [...root.querySelectorAll<HTMLButtonElement>('.key')]
  expect(keys).toHaveLength(12)
  keys[0].click()
  keys[11].click()
  expect(pressed).toEqual(['1', 'back'])
  app.unmount()
})
