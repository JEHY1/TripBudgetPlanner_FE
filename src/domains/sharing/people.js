/**
 * @typedef {import('@/domains/trip/api').ActorDto} Actor
 * @typedef {{ userId: string | null, nickname: string | null, loginIdMasked?: string | null }} Person
 */

export const WITHDRAWN_NAME = '탈퇴한 사용자'

/** 닉네임이 같은 다른 사람이 있는 닉네임. @param {Person[]} people */
export function duplicatedNicknames(people) {
  /** @type {Map<string, Set<string>>} */
  const users = new Map()
  for (const { userId, nickname } of people) {
    if (!userId || !nickname) continue
    users.set(nickname, (users.get(nickname) ?? new Set()).add(userId))
  }
  return new Set([...users].filter(([, ids]) => ids.size > 1).map(([nickname]) => nickname))
}

/**
 * 화면에 쓸 이름. 누구인지 모르면(`UNKNOWN`, 이전 서버) null이라 표시하지 않는다.
 * @param {Actor | null | undefined} actor
 * @param {Set<string>} [duplicated] 가려진 아이디를 함께 써야 구분되는 닉네임
 */
export function actorName(actor, duplicated) {
  if (actor?.state === 'WITHDRAWN') return WITHDRAWN_NAME
  if (actor?.state !== 'USER' || !actor.nickname) return null
  return duplicated?.has(actor.nickname) && actor.loginIdMasked ? `${actor.nickname}(${actor.loginIdMasked})` : actor.nickname
}
