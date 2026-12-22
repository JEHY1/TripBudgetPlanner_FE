import { ref } from 'vue'

/**
 * 초대 링크의 토큰. 이 탭의 sessionStorage에만 두고 주소, redirect, 콘솔, 화면에는 남기지 않는다.
 * 저장소를 쓸 수 없으면 메모리에만 두며, 그때는 새로고침하면 링크를 다시 열어야 한다.
 */
const KEY = 'enjoytrip:invite-token:v1'
/** 계약의 토큰 모양(43자). 잘리거나 다른 글자가 붙은 링크를 서버에 묻지 않는다. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/
let memory = ''

/** 토큰이 새로 들어올 때마다 는다. 열려 있는 초대 화면이 다시 읽는 신호다. */
export const inviteTokenVersion = ref(0)

/** @returns {string} 없으면 빈 문자열 */
export function readInviteToken() {
  if (memory) return memory
  try {
    memory = sessionStorage.getItem(KEY) ?? ''
  } catch {
    // 메모리에 있는 것만 쓴다.
  }
  return memory
}

/** @param {string} token */
export function keepInviteToken(token) {
  memory = token
  try {
    if (token) sessionStorage.setItem(KEY, token)
    else sessionStorage.removeItem(KEY)
  } catch {
    // 메모리에는 남아 있어 이 화면에서는 이어서 쓸 수 있다.
  }
}

/** 참여했거나 쓸 수 없게 된 토큰, 로그아웃·탈퇴·세션 만료로 끝난 사람의 토큰을 지운다. */
export function clearInviteToken() {
  keepInviteToken('')
}

/** 공유할 링크. 서버 주소가 아니라 지금 열려 있는 화면의 주소를 쓴다. @param {string} token */
export function inviteLink(token) {
  return `${window.location.origin}/invite#t=${token}`
}

/**
 * 주소가 `/invite#…`이면 토큰을 옮기고 주소에서 바로 지운다. 모양이 틀린 링크면 이전 토큰도 지워
 * 다른 초대를 이번 링크의 것으로 보여 주지 않는다.
 */
export function captureInviteToken() {
  const { pathname, hash } = window.location
  if (!/^\/invite\/?$/.test(pathname) || !hash) return
  window.history.replaceState(window.history.state, '', '/invite')
  const token = new URLSearchParams(hash.slice(1)).get('t') ?? ''
  keepInviteToken(TOKEN.test(token) ? token : '')
  inviteTokenVersion.value++
}
