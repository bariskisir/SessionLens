import type { LogLevel } from '@shared/types'

const serializeDetails = (details: unknown): string | undefined => {
  if (details === undefined) return undefined
  if (details instanceof Error) {
    return `${details.name}: ${details.message}\n${details.stack ?? ''}`.trim()
  }
  if (typeof details === 'string') return details
  try {
    return JSON.stringify(details)
  } catch {
    return String(details)
  }
}

const sendLog = (level: LogLevel, module: string, message: string, details?: unknown): void => {
  const serialized = serializeDetails(details)
  window.app?.writeLog({
    level,
    module,
    message,
    ...(serialized === undefined ? {} : { details: serialized }),
  })
}

export const createRendererLogger = (module: string) => ({
  error: (message: string, details?: unknown): void => sendLog('error', module, message, details),
  warn: (message: string, details?: unknown): void => sendLog('warn', module, message, details),
  info: (message: string, details?: unknown): void => sendLog('info', module, message, details),
  debug: (message: string, details?: unknown): void => sendLog('debug', module, message, details),
})
