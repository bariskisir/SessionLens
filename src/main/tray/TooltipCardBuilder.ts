import { resolveProviderIconKey } from '@shared/providers'
import type { TooltipCard, UsageSnapshot } from '@shared/types'

export const buildTooltipCards = (snapshot: UsageSnapshot): TooltipCard[] => {
  const metricCards: TooltipCard[] = []
  const balanceCards: TooltipCard[] = []

  for (const result of snapshot.results) {
    if (result.kind === 'metric') {
      metricCards.push({
        title: result.providerName,
        plan: result.plan ?? null,
        metrics: result.windows.map((window) => ({
          label: window.label,
          percent: window.usedPercent,
          detail: window.resetText ?? '',
          sub: window.subLabel ?? null,
        })),
        lines: [],
        icon: resolveProviderIconKey(result.providerId),
        notice: result.notice ?? null,
      })
    } else {
      balanceCards.push({
        title: result.providerName,
        plan: null,
        metrics: [],
        lines: [result.balanceText],
        icon: null,
      })
    }
  }

  return [...metricCards, ...balanceCards]
}
