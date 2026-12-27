export const maxBarWeightFor = (bars: Record<string, number>, providerName: string): number => {
  const allocatedToOthers = Object.entries(bars).reduce(
    (total, [name, allocation]) => total + (name === providerName ? 0 : allocation),
    0,
  )
  return Math.max(1, 100 - allocatedToOthers)
}

export const updateBarWeight = (
  bars: Record<string, number>,
  providerName: string,
  weight: number,
): Record<string, number> => {
  const next = { ...bars }
  if (weight <= 0) {
    delete next[providerName]
    return next
  }
  const limit = maxBarWeightFor(next, providerName)
  next[providerName] = Math.max(1, Math.min(limit, Math.round(weight)))
  return next
}

const insertBarAt = (
  bars: Record<string, number>,
  providerName: string,
  weight: number,
  insertIndex?: number,
): Record<string, number> => {
  const entries = Object.entries(bars)
  const index =
    insertIndex === undefined ? entries.length : Math.max(0, Math.min(entries.length, insertIndex))
  entries.splice(index, 0, [providerName, weight])
  const next: Record<string, number> = {}
  for (const [name, value] of entries) next[name] = value
  return next
}

export const addBarProvider = (
  bars: Record<string, number>,
  providerName: string,
  insertIndex?: number,
): Record<string, number> => {
  if (bars[providerName] !== undefined) return bars
  const totalWeight = Object.values(bars).reduce((sum, weight) => sum + weight, 0)
  const availableWeight = Math.max(0, 100 - totalWeight)

  if (availableWeight >= 2) {
    return insertBarAt(bars, providerName, Math.min(50, availableWeight), insertIndex)
  }

  const names = Object.keys(bars)
  const preferredName = insertIndex !== undefined ? names[insertIndex] : undefined
  const donorName =
    preferredName && (bars[preferredName] ?? 0) >= 2
      ? preferredName
      : names.reduce<string | null>((heaviest, candidate) => {
          const weight = bars[candidate] ?? 0
          if (weight < 2) return heaviest
          if (!heaviest || weight > (bars[heaviest] ?? 0)) return candidate
          return heaviest
        }, null)

  if (!donorName) {
    return availableWeight >= 1
      ? insertBarAt(bars, providerName, availableWeight, insertIndex)
      : bars
  }

  const donorWeight = bars[donorName] ?? 0
  const half = Math.max(1, Math.floor(donorWeight / 2))
  const next = { ...bars, [donorName]: donorWeight - half }
  return insertBarAt(next, providerName, half + availableWeight, insertIndex)
}

export const removeBarProvider = (
  bars: Record<string, number>,
  providerName: string,
): Record<string, number> => {
  if (bars[providerName] === undefined) return bars
  const next = { ...bars }
  delete next[providerName]
  return next
}

export const reorderBarProviders = (
  bars: Record<string, number>,
  sourceName: string,
  targetName: string,
): Record<string, number> => {
  if (sourceName === targetName) return bars
  const names = Object.keys(bars)
  const fromIndex = names.indexOf(sourceName)
  const toIndex = names.indexOf(targetName)
  if (fromIndex === -1 || toIndex === -1) return bars
  names.splice(fromIndex, 1)
  names.splice(toIndex, 0, sourceName)
  const next: Record<string, number> = {}
  for (const name of names) next[name] = bars[name] ?? 0
  return next
}
