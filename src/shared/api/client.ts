export interface AuthUser {
  id: string
  loginId: string
  nickname: string
}

interface LoginResponse {
  accessToken: string
  tokenType: string
  expiresIn: number
  user: AuthUser
}

interface AccessTokenResponse {
  accessToken: string
  tokenType: string
  expiresIn: number
}

interface ProblemResponse {
  code?: string
}

interface RequestOptions {
  method?: string
  body?: unknown
  authenticated?: boolean
  retryUnauthorized?: boolean
  headers?: HeadersInit
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1').replace(/\/$/, '')

let accessToken: string | null = null
let refreshRequest: Promise<string | null> | null = null
let onSessionExpired: (reason: 'expired' | 'csrf') => void = () => undefined

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(code)
    this.name = 'ApiError'
  }
}

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function configureSessionExpiredHandler(handler: (reason: 'expired' | 'csrf') => void) {
  onSessionExpired = handler
}

async function responseError(response: Response): Promise<ApiError> {
  let code = `HTTP_${response.status}`
  try {
    const body = (await response.json()) as ProblemResponse
    if (typeof body.code === 'string') code = body.code
  } catch {
    // Error responses without a JSON body still retain their HTTP status.
  }

  const retryAfter = Number(response.headers.get('Retry-After'))
  return new ApiError(
    response.status,
    code,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  )
}

async function refreshAccessToken(notifyExpired: boolean): Promise<string | null> {
  if (refreshRequest) return refreshRequest

  refreshRequest = (async () => {
    const refresh = async () => {
      let response: Response
      try {
        response = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Refresh-Request': '1' },
        })
      } catch {
        throw new ApiError(0, 'NETWORK_ERROR')
      }

      if (response.status === 401 || response.status === 403) {
        setAccessToken(null)
        if (response.status === 403 && !notifyExpired) throw await responseError(response)
        if (notifyExpired) onSessionExpired(response.status === 403 ? 'csrf' : 'expired')
        return null
      }
      if (!response.ok) throw await responseError(response)

      const result = (await response.json()) as AccessTokenResponse
      setAccessToken(result.accessToken)
      return result.accessToken
    }

    return navigator.locks
      ? navigator.locks.request('enjoytrip-auth-refresh', refresh)
      : refresh()
  })()

  try {
    return await refreshRequest
  } finally {
    refreshRequest = null
  }
}

async function sendRequest<T>(
  path: string,
  options: RequestOptions,
  retryUnauthorized: boolean,
  sentToken: string | null,
): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  if (options.authenticated !== false && accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR')
  }

  if (
    response.status === 401 &&
    options.authenticated !== false &&
    retryUnauthorized &&
    sentToken
  ) {
    if (accessToken && accessToken !== sentToken) {
      return sendRequest<T>(path, options, false, accessToken)
    }

    const refreshedToken = await refreshAccessToken(true)
    if (refreshedToken) return sendRequest<T>(path, options, false, refreshedToken)
  }

  if (!response.ok) throw await responseError(response)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  return sendRequest<T>(
    path,
    options,
    options.retryUnauthorized !== false,
    options.authenticated === false ? null : accessToken,
  )
}

export async function restoreSession(): Promise<AuthUser | null> {
  const token = await refreshAccessToken(false)
  if (!token) return null
  return apiRequest<AuthUser>('/users/me')
}

export async function loginRequest(loginId: string, password: string): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: { loginId, password },
    authenticated: false,
  })
}

export function registerRequest(input: {
  loginId: string
  password: string
  nickname: string
}): Promise<AuthUser> {
  return apiRequest<AuthUser>('/auth/register', {
    method: 'POST',
    body: input,
    authenticated: false,
  })
}
