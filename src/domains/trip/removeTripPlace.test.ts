import { afterEach, describe, expect, it, vi } from 'vitest'
import { removeTripPlace } from './api'
import { ApiError } from '@/shared/api/client'

afterEach(() => vi.unstubAllGlobals())

describe('removeTripPlace', () => {
  it('trip version을 If-Match로 보내고 응답 ETag를 새 trip version으로 돌려준다', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204, headers: { ETag: '"8"' } }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(removeTripPlace('1', '20', 7)).resolves.toEqual({ tripVersion: 8 })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/trips\/1\/places\/20$/)
    expect(init.method).toBe('DELETE')
    expect(new Headers(init.headers).get('If-Match')).toBe('"7"')
  })

  it('412 VERSION_CONFLICT는 ApiError로 올려 스토어가 다시 불러오게 한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: 'VERSION_CONFLICT', status: 412 }), {
            status: 412,
            headers: { 'Content-Type': 'application/problem+json' },
          }),
      ),
    )
    const failure = await removeTripPlace('1', '20', 7).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).status).toBe(412)
  })

  it('version이 없으면 요청을 보내지 않는다', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(removeTripPlace('1', '20', Number.NaN)).rejects.toThrow('INVALID_TRIP_VERSION')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
