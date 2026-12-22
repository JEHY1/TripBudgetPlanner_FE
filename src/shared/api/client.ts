export interface AuthUser {
  id: string
  loginId: string
  nickname: string
  /** 튜토리얼을 봤거나 건너뛰었는지. 이전 서버에는 없고, 없으면 본 것으로 여긴다. */
  tutorialCompleted?: boolean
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

export interface ProblemFieldError {
  field: string
  code: string
  message?: string
}

/** RFC 9457 Problem Details + 계약 확장 필드. 분기는 `code`로만 하고 `detail`은 화면에 쓰지 않는다. */
interface ProblemResponse {
  code?: unknown
  errors?: unknown
  expenseId?: unknown
  resourceId?: unknown
  resourceLocation?: unknown
}

export interface ProblemExtensions {
  /** 400 `VALIDATION_ERROR`의 필드 단위 오류 */
  errors: ProblemFieldError[]
  /** 409 `RECEIPT_ALREADY_CONFIRMED`의 기존 소비 ID */
  expenseId: string | null
  /** 409 `IDEMPOTENCY_RESULT_EXPIRED`의 결과 리소스 */
  resourceId: string | null
  resourceLocation: string | null
}

interface RequestOptions {
  method?: string
  /** 객체는 JSON으로 보내고, `FormData`는 multipart 그대로 보낸다(Content-Type은 브라우저가 정함). */
  body?: unknown
  authenticated?: boolean
  retryUnauthorized?: boolean
  headers?: HeadersInit
  /** 이미지 같은 바이너리 응답은 'blob' */
  responseType?: 'json' | 'blob'
  /** 끊으면 `NETWORK_ERROR`로 실패하고, refresh 뒤의 재전송도 하지 않는다. */
  signal?: AbortSignal
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1').replace(/\/$/, '')

let accessToken: string | null = null
let refreshRequest: Promise<string | null> | null = null
let onSessionExpired: (reason: 'expired' | 'csrf') => void = () => undefined

const EMPTY_EXTENSIONS: ProblemExtensions = {
  errors: [],
  expenseId: null,
  resourceId: null,
  resourceLocation: null,
}

export class ApiError extends Error {
  readonly errors: ProblemFieldError[]
  readonly expenseId: string | null
  readonly resourceId: string | null
  readonly resourceLocation: string | null

  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfterSeconds: number | null = null,
    extensions: ProblemExtensions = EMPTY_EXTENSIONS,
  ) {
    super(code)
    this.name = 'ApiError'
    this.errors = extensions.errors
    this.expenseId = extensions.expenseId
    this.resourceId = extensions.resourceId
    this.resourceLocation = extensions.resourceLocation
  }

  /** `errors[]`에서 필드별 첫 오류 코드를 모은다. */
  fieldErrors(): Record<string, string> {
    const result: Record<string, string> = {}
    for (const item of this.errors) {
      if (!(item.field in result)) result[item.field] = item.code
    }
    return result
  }
}

export interface ApiResponse<T> {
  data: T
  /** 응답 `ETag`에서 꺼낸 버전 (없거나 형식이 다르면 null) */
  version: number | null
  /** 응답 `Location` 헤더 (없으면 null) */
  location: string | null
  /** 응답 `Retry-After` 초 (없으면 null) */
  retryAfterSeconds: number | null
  /** 같은 멱등 키의 저장된 답이면 true. 그 뒤 바뀐 내용은 들어 있지 않다. */
  replayed: boolean
}

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function configureSessionExpiredHandler(handler: (reason: 'expired' | 'csrf') => void) {
  onSessionExpired = handler
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function fieldErrorsOf(value: unknown): ProblemFieldError[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const { field, code, message } = item as Record<string, unknown>
    if (typeof field !== 'string' || typeof code !== 'string') return []
    return [{ field, code, ...(typeof message === 'string' ? { message } : {}) }]
  })
}

async function responseError(response: Response): Promise<ApiError> {
  let code = `HTTP_${response.status}`
  let extensions = EMPTY_EXTENSIONS
  try {
    const body = (await response.json()) as ProblemResponse
    if (typeof body.code === 'string') code = body.code
    extensions = {
      errors: fieldErrorsOf(body.errors),
      expenseId: optionalString(body.expenseId),
      resourceId: optionalString(body.resourceId),
      resourceLocation: optionalString(body.resourceLocation),
    }
  } catch {
    // Error responses without a JSON body still retain their HTTP status.
  }

  const retryAfter = Number(response.headers.get('Retry-After'))
  return new ApiError(
    response.status,
    code,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    extensions,
  )
}

/** `ETag: "12"`(약한 태그 `W/"12"` 포함)에서 버전 숫자를 꺼낸다. */
export function versionFromETag(etag: string | null): number | null {
  const match = etag?.trim().match(/^(?:W\/)?"(\d+)"$/)
  if (!match) return null
  const version = Number(match[1])
  return Number.isSafeInteger(version) ? version : null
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
  wasRetried = false,
): Promise<ApiResponse<T>> {
  const headers = new Headers(options.headers)
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData
  if (options.body !== undefined && !isFormData) headers.set('Content-Type', 'application/json')
  if (options.authenticated !== false && accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      signal: options.signal,
      body:
        options.body === undefined
          ? undefined
          : isFormData
            ? (options.body as FormData)
            : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR')
  }

  if (response.status === 401 && options.authenticated !== false) {
    if (wasRetried) {
      // refresh 후 재요청까지 401이면 세션을 끝낸다. 그 사이 다른 요청이 새 토큰을 받았다면 그 세션은 건드리지 않는다.
      if (!accessToken || accessToken === sentToken) {
        setAccessToken(null)
        onSessionExpired('expired')
      }
    } else if (retryUnauthorized && sentToken) {
      if (accessToken && accessToken !== sentToken) {
        return sendRequest<T>(path, options, false, accessToken, true)
      }

      const refreshedToken = await refreshAccessToken(true)
      if (refreshedToken) return sendRequest<T>(path, options, false, refreshedToken, true)
    }
  }

  if (!response.ok) throw await responseError(response)
  const version = versionFromETag(response.headers.get('ETag'))
  const location = response.headers.get('Location')
  const retryAfter = Number(response.headers.get('Retry-After'))
  const meta = {
    version,
    location,
    retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    replayed: response.headers.get('Idempotency-Replayed') === 'true',
  }
  if (response.status === 204) return { data: undefined as T, ...meta }
  if (options.responseType === 'blob') return { data: (await response.blob()) as T, ...meta }
  return { data: (await response.json()) as T, ...meta }
}

/** 본문과 함께 응답 `ETag` 버전이 필요할 때 쓴다. */
export function apiRequestWithMeta<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse<T>> {
  return sendRequest<T>(
    path,
    options,
    options.retryUnauthorized !== false,
    options.authenticated === false ? null : accessToken,
  )
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  return (await apiRequestWithMeta<T>(path, options)).data
}

/**
 * `ms` 안에 끝나지 않으면 요청을 끊고 `TIMEOUT`으로 실패한다. 끊긴 뒤에는 다시 보내지 않는다.
 * `outer`가 끊기면 이 요청도 바로 끊는다.
 */
export async function limitRequest<T>(
  ms: number,
  send: (signal: AbortSignal) => Promise<T>,
  outer?: AbortSignal,
): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let onOuterAbort: () => void = () => undefined
  const stopped = new Promise<never>((_resolve, reject) => {
    const stop = (code: string) => {
      controller.abort()
      reject(new ApiError(0, code))
    }
    onOuterAbort = () => stop('NETWORK_ERROR')
    timer = setTimeout(() => stop('TIMEOUT'), ms)
    if (outer?.aborted) onOuterAbort()
    else outer?.addEventListener('abort', onOuterAbort)
  })
  try {
    return await Promise.race([send(controller.signal), stopped])
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', onOuterAbort)
  }
}

/** 만료된 액세스 토큰을 새로 받는다. 세션이 이미 끝났으면 null이며, 만료 안내 화면으로 보내지는 않는다. */
export function renewAccessToken(): Promise<string | null> {
  return refreshAccessToken(false)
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
