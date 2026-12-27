export class HttpError extends Error {
  public constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

type FetchFunction = typeof fetch

let electronFetch: FetchFunction | null | undefined

const loadElectronFetch = async (): Promise<FetchFunction | null> => {
  try {
    const versions = (globalThis as { process?: { versions?: Record<string, string> } }).process
      ?.versions
    if (!versions || !('electron' in versions)) return null
    const electron = (await import('electron')) as unknown as { net?: { fetch?: unknown } }
    const candidate = electron.net?.fetch
    if (typeof candidate !== 'function') return null
    return (candidate as FetchFunction).bind(electron.net)
  } catch {
    return null
  }
}

export const httpFetch = async (
  input: Parameters<FetchFunction>[0],
  init?: Parameters<FetchFunction>[1],
): Promise<Response> => {
  if (electronFetch === undefined) electronFetch = await loadElectronFetch()
  const implementation = electronFetch ?? globalThis.fetch
  return implementation(input, init)
}

const readErrorDetail = async (response: Response): Promise<string> => {
  const body = await response.text()
  return body.length > 240 ? body.slice(0, 240) : body
}

export const fetchJson = async (
  input: string | URL | Request,
  init?: RequestInit,
): Promise<unknown> => {
  const response = await httpFetch(input, init)
  if (!response.ok) {
    const detail = await readErrorDetail(response)
    throw new HttpError(
      `Provider request failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}.`,
      response.status,
    )
  }
  return (await response.json()) as unknown
}

export const getJsonWithHeaders = (
  url: string,
  headers: Record<string, string>,
): Promise<unknown> => fetchJson(new Request(url, { headers }))

export const getJsonWithBearer = (url: string, apiKey: string): Promise<unknown> =>
  getJsonWithHeaders(url, { Authorization: `Bearer ${apiKey}` })

export const getJsonWithKeyHeader = (
  url: string,
  apiKey: string,
  headerName: string,
): Promise<unknown> => getJsonWithHeaders(url, { [headerName]: apiKey })

export const postJsonWithHeaders = (
  url: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<unknown> =>
  fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })

export const postFormJson = async (url: string, body: URLSearchParams): Promise<unknown> => {
  const response = await httpFetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  })
  if (!response.ok) {
    const detail = await readErrorDetail(response)
    throw new HttpError(
      `Token refresh failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}.`,
      response.status,
    )
  }
  return (await response.json()) as unknown
}

export const postJsonRaw = (url: string, payload: unknown): Promise<Response> =>
  httpFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const sendAndDrain = async (
  method: string,
  url: string,
  payload: unknown,
  headers: Record<string, string>,
  operation: string,
): Promise<void> => {
  const requestHeaders = { ...headers }
  if (method === 'POST') {
    requestHeaders['Content-Type'] = requestHeaders['Content-Type'] ?? 'application/json'
  }
  const init: RequestInit = { method, headers: requestHeaders }
  if (method === 'POST') init.body = JSON.stringify(payload)
  const response = await httpFetch(url, init)
  if (!response.ok) {
    const detail = await readErrorDetail(response)
    throw new HttpError(
      `${operation} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}.`,
      response.status,
    )
  }
  if (!response.body) {
    await response.text()
    return
  }
  const reader = response.body.getReader()
  try {
    while (!(await reader.read()).done) {
      // Drain stream without buffering chunks in memory.
    }
  } finally {
    reader.releaseLock()
  }
}
