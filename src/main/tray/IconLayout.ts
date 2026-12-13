import { BAR_PROVIDER_NAMES } from '@shared/providers'
import type { ProviderResult, TrayIconLayoutSettings, UsageWindow } from '@shared/types'

export interface IconBar {
  usedPercent: number | null
  weight: number
  provider: string
}

const defaultBars = (results: ProviderResult[]): IconBar[] => {
  const bars: IconBar[] = []
  for (const result of results) {
    if (result.kind !== 'metric') continue
    for (const window of result.windows) {
      bars.push({ usedPercent: window.usedPercent, weight: 1, provider: result.providerName })
    }
  }
  return bars
}

const windowsByProvider = (results: ProviderResult[]): Map<string, UsageWindow[]> => {
  const grouped = new Map<string, UsageWindow[]>()
  for (const result of results) {
    if (result.kind !== 'metric') continue
    const windows = grouped.get(result.providerName) ?? []
    for (const window of result.windows) windows.push(window)
    if (windows.length > 0) grouped.set(result.providerName, windows)
  }
  return grouped
}

const manualBars = (results: ProviderResult[], settings: TrayIconLayoutSettings): IconBar[] => {
  const grouped = windowsByProvider(results)
  const bars: IconBar[] = []
  let totalWeight = 0

  for (const [providerName, weight] of Object.entries(settings.bars)) {
    if (!BAR_PROVIDER_NAMES.has(providerName)) continue
    const windows = grouped.get(providerName)
    if (!windows || windows.length === 0) {
      bars.push({ usedPercent: null, weight, provider: providerName })
      totalWeight += weight
      continue
    }
    const weightPerWindow = weight / windows.length
    for (const window of windows) {
      bars.push({
        usedPercent: window.usedPercent,
        weight: weightPerWindow,
        provider: window.providerName,
      })
    }
    totalWeight += weight
  }

  if (bars.length > 0 && totalWeight < 100) {
    bars.push({ usedPercent: null, weight: 100 - totalWeight, provider: 'None' })
  }

  return bars
}

export const computeIconBars = (
  results: ProviderResult[],
  settings?: TrayIconLayoutSettings | null,
): IconBar[] => {
  const normalized = settings ?? { mode: 'auto' as const, bars: {} }
  const bars = normalized.mode === 'manual' ? manualBars(results, normalized) : defaultBars(results)
  if (bars.length === 0) bars.push({ usedPercent: null, weight: 1, provider: 'None' })
  return bars
}
