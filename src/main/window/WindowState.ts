export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface PersistedWindowState {
  revision: 1
  bounds: WindowBounds
  maximized: boolean
  fullScreen: boolean
}

const isIntInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const parseBounds = (input: unknown): WindowBounds | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (
    !isIntInRange(record.x, -100_000, 100_000) ||
    !isIntInRange(record.y, -100_000, 100_000) ||
    !isIntInRange(record.width, 1, 100_000) ||
    !isIntInRange(record.height, 1, 100_000)
  ) {
    return null
  }
  return { x: record.x, y: record.y, width: record.width, height: record.height }
}

export const parsePersistedWindowState = (input: unknown): PersistedWindowState | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (
    record.revision !== 1 ||
    typeof record.maximized !== 'boolean' ||
    typeof record.fullScreen !== 'boolean'
  ) {
    return null
  }
  const bounds = parseBounds(record.bounds)
  if (!bounds) return null
  return {
    revision: 1,
    bounds,
    maximized: record.maximized,
    fullScreen: record.fullScreen,
  }
}

const intersectionArea = (left: WindowBounds, right: WindowBounds): number => {
  const width = Math.max(
    0,
    Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x),
  )
  const height = Math.max(
    0,
    Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y),
  )
  return width * height
}

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(Math.max(value, minimum), maximum)

export const fitWindowBoundsToDisplays = (
  bounds: WindowBounds,
  workAreas: WindowBounds[],
): WindowBounds | null => {
  let bestWorkArea: WindowBounds | null = null
  let bestIntersection = 0
  for (const workArea of workAreas) {
    const area = intersectionArea(bounds, workArea)
    if (area <= bestIntersection) continue
    bestIntersection = area
    bestWorkArea = workArea
  }
  if (!bestWorkArea) return null

  const width = Math.min(bounds.width, bestWorkArea.width)
  const height = Math.min(bounds.height, bestWorkArea.height)
  return {
    x: clamp(bounds.x, bestWorkArea.x, bestWorkArea.x + bestWorkArea.width - width),
    y: clamp(bounds.y, bestWorkArea.y, bestWorkArea.y + bestWorkArea.height - height),
    width,
    height,
  }
}
