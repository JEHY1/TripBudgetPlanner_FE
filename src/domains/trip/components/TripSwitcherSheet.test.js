// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import TripSwitcherSheet from './TripSwitcherSheet.vue'
import { useTripStore } from '../stores/tripStore'
import { button, createTestRouter, mountPages, settle, usePinia } from '@/test/mountPage'
import { tripWorkspace } from '@/test/chatApi'

let page
afterEach(() => page?.unmount())

it('여행을 삭제하기 전에 챗봇 대화도 함께 삭제되고 되돌릴 수 없다고 알린다', async () => {
  usePinia()
  const trips = useTripStore()
  trips.workspaces = [tripWorkspace('t-1')]
  trips.currentId = 't-1'
  const remove = vi.spyOn(trips, 'deleteTrip').mockResolvedValue(undefined)
  page = await mountPages(createTestRouter({ home: TripSwitcherSheet }), '/')
  page.overlay.querySelector('.delete').click()
  await settle()
  const confirm = page.overlay.querySelector('[role="alertdialog"]')
  expect(confirm.textContent).toContain('챗봇 대화도 함께 삭제되고 되돌릴 수 없어요.')
  expect(remove).not.toHaveBeenCalled()
  button(confirm, '삭제').click()
  await settle()
  expect(remove).toHaveBeenCalledWith('t-1')
})
