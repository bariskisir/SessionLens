export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const asNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed !== '' && Number.isFinite(Number(trimmed))) return Number(trimmed)
  }
  return null
}

export const asLooseNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').replace(/\$/g, '').replace(/%/g, '').trim()
    if (cleaned !== '' && Number.isFinite(Number(cleaned))) return Number(cleaned)
  }
  return null
}

export const getString = (element: unknown, ...propertyNames: string[]): string | null => {
  if (!isRecord(element)) return null
  for (const name of propertyNames) {
    const value = element[name]
    if (typeof value === 'string') return value
  }
  return null
}

export const getNumber = (element: unknown, ...propertyNames: string[]): number | null => {
  if (!isRecord(element)) return null
  for (const name of propertyNames) {
    const parsed = asNumber(element[name])
    if (parsed !== null) return parsed
  }
  return null
}

export const getRecord = (
  element: unknown,
  ...propertyNames: string[]
): Record<string, unknown> | null => {
  if (!isRecord(element)) return null
  for (const name of propertyNames) {
    const value = element[name]
    if (isRecord(value)) return value
  }
  return null
}

export const getArray = (element: unknown, ...propertyNames: string[]): unknown[] | null => {
  if (!isRecord(element)) return null
  for (const name of propertyNames) {
    const value = element[name]
    if (Array.isArray(value)) return value
  }
  return null
}

export const getBoolean = (element: unknown, propertyName: string): boolean =>
  isRecord(element) && element[propertyName] === true

export const getPath = (root: unknown, path: readonly string[]): unknown => {
  let current: unknown = root
  for (const segment of path) {
    if (!isRecord(current)) return null
    current = current[segment]
  }
  return current
}

export const readAccessToken = (document: unknown): string | null =>
  getString(document, 'access_token', 'accessToken')

export const clampPercent = (value: number): number =>
  Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0

export const normalizeFractionOrPercent = (value: number | null): number | null => {
  if (value === null) return null
  const percent = Math.abs(value) < 1 ? value * 100 : value
  return clampPercent(percent)
}

export const parseEpoch = (epoch: number): Date => {
  const seconds = Math.abs(epoch) > 10_000_000_000 ? epoch / 1000 : epoch
  return new Date(Math.trunc(seconds) * 1_000)
}

export const parseDateValue = (raw: unknown): Date | null => {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return parseEpoch(raw)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    if (/^[0-9.+-]+$/.test(trimmed)) {
      const numeric = Number(trimmed)
      if (Number.isFinite(numeric)) return parseEpoch(numeric)
    }
    const parsed = new Date(trimmed)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  return null
}
