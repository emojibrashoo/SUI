export type SupportedNetwork = 'testnet' | 'mainnet'

export type RequestedCall = {
  package: string
  module: string
  function: string
}

export type SponsorPayload = {
  transactionKind: string
  sender: string
  requestedCalls: RequestedCall[]
  maxGasBudget?: number
  network?: SupportedNetwork
  idempotencyKey?: string
}

export type GasStationErrorBody = {
  error?: {
    code?: string
    message?: string
  }
  code?: string
  message?: string
}

export class GasStationApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'GasStationApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export type HealthResponse = {
  ok: boolean
  service?: string
  network?: string
  timestamp?: string
}

export type ValidateAuthResponse = {
  ok?: boolean
  valid?: boolean
  [key: string]: unknown
}

export type SponsorQuoteResponse = {
  [key: string]: unknown
}

export type SponsorSignResponse = {
  transactionBytes: string
  sponsorSignature: string
  [key: string]: unknown
}

const DEFAULT_BASE_URL = 'https://opensignal.onrender.com'
const RETRYABLE_STATUS = new Set([502, 503, 504])
const MAX_RETRIES = 3

function getEnv(name: string): string | undefined {
  const env = import.meta.env as Record<string, string | undefined>
  return env[name]
}

function getBaseUrl(): string {
  const baseUrl =
    getEnv('GAS_STATION_BASE_URL') ??
    getEnv('VITE_GAS_STATION_BASE_URL') ??
    DEFAULT_BASE_URL

  return baseUrl.replace(/\/+$/, '')
}

function getApiKey(): string {
  const apiKey = getEnv('GAS_STATION_API_KEY') ?? getEnv('VITE_GAS_STATION_API_KEY')

  if (!apiKey) {
    throw new Error('Missing GAS_STATION_API_KEY environment variable')
  }

  return apiKey
}

function isDev(): boolean {
  return Boolean(import.meta.env.DEV)
}

function devLog(message: string, meta?: unknown) {
  if (isDev()) {
    console.log(`[gas-station] ${message}`, meta ?? '')
  }
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

function toGasStationErrorMessage(status: number, body?: GasStationErrorBody): string {
  const code = body?.error?.code ?? body?.code ?? 'UNKNOWN'
  const message = body?.error?.message ?? body?.message ?? 'Request failed'
  return `HTTP ${status} | ${code} | ${message}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getNestedRecord(
  source: Record<string, unknown>,
  key: string,
): Record<string, unknown> | undefined {
  const value = source[key]
  return isRecord(value) ? value : undefined
}

function pickString(
  source: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.length > 0) {
      return value
    }
  }

  return undefined
}

async function parseJsonBody(response: Response): Promise<unknown | undefined> {
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    return undefined
  }

  try {
    return await response.json()
  } catch {
    return undefined
  }
}

type RequestOptions = {
  method: 'GET' | 'POST'
  body?: unknown
}

async function requestJson<T>(path: string, options: RequestOptions): Promise<T> {
  const baseUrl = getBaseUrl()
  const apiKey = getApiKey()
  const url = `${baseUrl}${path}`

  const headers: Record<string, string> = {
    'x-api-key': apiKey,
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  let lastError: unknown

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      devLog(`Request ${options.method} ${path}`, {
        attempt: attempt + 1,
      })

      const response = await fetch(url, {
        method: options.method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      })

      if (!response.ok) {
        const errorBody = (await parseJsonBody(response)) as GasStationErrorBody | undefined
        const apiError = new GasStationApiError(
          toGasStationErrorMessage(response.status, errorBody),
          response.status,
          errorBody?.error?.code ?? errorBody?.code,
          errorBody,
        )

        if (RETRYABLE_STATUS.has(response.status) && attempt < MAX_RETRIES) {
          const backoffMs = 250 * 2 ** attempt
          devLog(`Retrying ${path} after ${backoffMs}ms`, { status: response.status })
          await delay(backoffMs)
          continue
        }

        throw apiError
      }

      const data = (await parseJsonBody(response)) as T | undefined
      if (data === undefined) {
        throw new GasStationApiError('Expected JSON response but received empty/non-JSON', response.status)
      }

      devLog(`Success ${options.method} ${path}`)
      return data
    } catch (error) {
      lastError = error
      if (error instanceof GasStationApiError) {
        throw error
      }

      if (attempt < MAX_RETRIES) {
        const backoffMs = 250 * 2 ** attempt
        devLog(`Network error retry for ${path} after ${backoffMs}ms`)
        await delay(backoffMs)
        continue
      }
    }
  }

  if (lastError instanceof Error) {
    throw lastError
  }

  throw new Error(`Request failed for ${path}`)
}

function normalizeSponsorSignResponse(response: Record<string, unknown>): SponsorSignResponse {
  const candidates: Record<string, unknown>[] = [
    response,
    getNestedRecord(response, 'data') ?? {},
    getNestedRecord(response, 'result') ?? {},
  ]

  const transactionKeys = [
    'transactionBytes',
    'bytes',
    'txBytes',
    'sponsoredTransactionBytes',
    'signedTransactionBytes',
  ]
  const signatureKeys = ['sponsorSignature', 'signature', 'sponsorSig']

  const transactionBytes = candidates
    .map((entry) => pickString(entry, transactionKeys))
    .find(Boolean)

  let sponsorSignature = candidates
    .map((entry) => pickString(entry, signatureKeys))
    .find(Boolean)

  if (!sponsorSignature) {
    for (const entry of candidates) {
      const signatures = entry.signatures
      if (Array.isArray(signatures)) {
        const firstSignature = signatures.find(
          (value): value is string => typeof value === 'string' && value.length > 0,
        )
        if (firstSignature) {
          sponsorSignature = firstSignature
          break
        }
      }
    }
  }

  const errorBody = (isRecord(response.error) ? response.error : response) as GasStationErrorBody
  const hasBackendError =
    typeof errorBody?.error?.message === 'string' || typeof errorBody?.message === 'string'

  if (hasBackendError && (!transactionBytes || !sponsorSignature)) {
    const code = errorBody?.error?.code ?? errorBody?.code ?? 'UNKNOWN'
    const message = errorBody?.error?.message ?? errorBody?.message ?? 'Request failed'
    throw new Error(`Backend error | ${code} | ${message}`)
  }

  if (!transactionBytes || !sponsorSignature) {
    const topLevelKeys = Object.keys(response)
    devLog('Unexpected /v1/sponsor/sign response shape', {
      keys: topLevelKeys,
    })
    throw new Error(
      `Invalid /v1/sponsor/sign response: missing transactionBytes or sponsorSignature (keys: ${topLevelKeys.join(', ')})`,
    )
  }

  return {
    ...response,
    transactionBytes,
    sponsorSignature,
  }
}

export async function healthCheck(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/health', { method: 'GET' })
}

export async function validateAuth(payload: Record<string, unknown> = {}): Promise<ValidateAuthResponse> {
  return requestJson<ValidateAuthResponse>('/v1/auth/validate', {
    method: 'POST',
    body: payload,
  })
}

export async function sponsorQuote(payload: SponsorPayload): Promise<SponsorQuoteResponse> {
  return requestJson<SponsorQuoteResponse>('/v1/sponsor/quote', {
    method: 'POST',
    body: payload,
  })
}

export async function sponsorSign(payload: SponsorPayload): Promise<SponsorSignResponse> {
  const response = await requestJson<Record<string, unknown>>('/v1/sponsor/sign', {
    method: 'POST',
    body: payload,
  })

  return normalizeSponsorSignResponse(response)
}
