export const currency = (value: number, symbol = '$'): string => `${symbol}${value.toFixed(2)}`

const CURRENCY_SYMBOLS: Record<string, string> = {
  usd: '$',
  eur: '€',
  gbp: '£',
  jpy: '¥',
  cny: '¥',
  krw: '₩',
  inr: '₹',
  rub: '₽',
  try: '₺',
  brl: 'R$',
  cad: 'C$',
  aud: 'A$',
  chf: 'CHF',
  sek: 'kr',
  nok: 'kr',
  dkk: 'kr',
  pln: 'zł',
  mxn: 'MX$',
  zar: 'R',
  aed: 'AED',
  sar: 'SAR',
}

export const currencyForUnit = (value: number, unit: string | null | undefined): string => {
  const label = unit?.trim()
  if (!label) return currency(value)
  const symbol = CURRENCY_SYMBOLS[label.toLowerCase()]
  return symbol ? currency(value, symbol) : `${value.toFixed(2)} ${label}`
}

export const capitalize = (value: string): string =>
  value.length === 0 ? value : value.charAt(0).toUpperCase() + value.slice(1)

export const formatDayMonth = (date: Date): string => {
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  return `${dd}.${mm}`
}

export const resetDuration = (durationMs: number): string => {
  if (durationMs <= 0) return 'now'
  if (durationMs >= 86_400_000) {
    const totalMinutes = Math.ceil(durationMs / 60_000)
    const hours = Math.floor((totalMinutes % 1_440) / 60)
    const minutes = totalMinutes % 60
    const days = Math.floor(totalMinutes / 1_440)
    if (hours > 0) return `${days}d ${hours}h`
    if (minutes > 0) return `${days}d ${minutes}m`
    return `${days}d`
  }
  const totalMinutes = Math.max(1, Math.ceil(durationMs / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours >= 1 ? `${hours}h ${minutes}m` : `${minutes}m`
}
