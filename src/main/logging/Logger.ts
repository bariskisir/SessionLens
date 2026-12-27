import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { mkdir, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { LogLevel, RendererLogEntry } from '@shared/types'

const MAX_LOG_SIZE_BYTES = 10 * 1024 * 1024
const GENERAL_RETENTION_DAYS = 30
const ERROR_RETENTION_DAYS = 60

const LOG_LEVEL_RANK: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  verbose: 3,
  debug: 4,
}

const pad2 = (value: number): string => String(value).padStart(2, '0')
const pad3 = (value: number): string => String(value).padStart(3, '0')

export interface AppLogger {
  error(module: string, message: string, details?: unknown): void
  warn(module: string, message: string, details?: unknown): void
  info(module: string, message: string, details?: unknown): void
  debug(module: string, message: string, details?: unknown): void
}

export class Logger implements AppLogger {
  private level: LogLevel | null = null
  private directoryReady = false

  public constructor(
    private readonly logsDirectory: string,
    level: LogLevel,
  ) {
    this.setLevel(level)
    void this.pruneExpiredLogs()
  }

  public getLogsDirectory(): string {
    return this.logsDirectory
  }

  public setLevel(level: LogLevel): void {
    if (this.level === level) return
    this.level = level
    this.info('Logger', `Log level changed to ${level}.`)
  }

  public writeRenderer(entry: RendererLogEntry): void {
    this.write(entry.level, `Renderer:${entry.module}`, entry.message, entry.details)
  }

  public error(module: string, message: string, details?: unknown): void {
    this.write('error', module, message, details)
  }

  public warn(module: string, message: string, details?: unknown): void {
    this.write('warn', module, message, details)
  }

  public info(module: string, message: string, details?: unknown): void {
    this.write('info', module, message, details)
  }

  public debug(module: string, message: string, details?: unknown): void {
    this.write('debug', module, message, details)
  }

  private isEnabled(level: LogLevel): boolean {
    if (this.level === null) return true
    if (level === 'error') return true
    if (level === 'warn' && this.level !== 'error') return true
    return LOG_LEVEL_RANK[level] <= LOG_LEVEL_RANK[this.level]
  }

  private write(level: LogLevel, module: string, message: string, details?: unknown): void {
    if (!this.isEnabled(level)) return
    const now = new Date()
    const detail = this.serializeDetails(details)
    const text = `[${module}] ${message}${detail ? ` | ${detail}` : ''}`
    const dateStamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
    const timeStamp = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}.${pad3(now.getMilliseconds())}`

    if (this.level === null || LOG_LEVEL_RANK[level] <= LOG_LEVEL_RANK[this.level]) {
      this.writeConsole(level, `[${timeStamp}] [${level}] ${text}`)
      this.appendToFile('app', dateStamp, `[${dateStamp} ${timeStamp}] [${level}] ${text}\n`)
    }

    const errorThreshold = this.level === 'error' ? LOG_LEVEL_RANK.error : LOG_LEVEL_RANK.warn
    if (LOG_LEVEL_RANK[level] <= errorThreshold) {
      this.appendToFile('app-error', dateStamp, `[${dateStamp} ${timeStamp}] [${level}] ${text}\n`)
    }
  }

  private writeConsole(level: LogLevel, line: string): void {
    if (level === 'error') console.error(line)
    else if (level === 'warn') console.warn(line)
    else if (level === 'debug') console.debug(line)
    else console.info(line)
  }

  private appendToFile(prefix: string, dateStamp: string, line: string): void {
    try {
      if (!this.directoryReady) {
        mkdirSync(this.logsDirectory, { recursive: true })
        this.directoryReady = true
      }
      const filePath = join(this.logsDirectory, `${prefix}.${dateStamp}.log`)
      try {
        if (statSync(filePath).size >= MAX_LOG_SIZE_BYTES) {
          renameSync(filePath, `${filePath}.old`)
        }
      } catch {
        // File does not exist yet or cannot be rotated; append directly.
      }
      appendFileSync(filePath, line, 'utf8')
    } catch {
      // Never crash application flow on log disk failures.
    }
  }

  private serializeDetails(details: unknown): string {
    if (details === undefined) return ''
    if (details instanceof Error) {
      return `${details.name}: ${details.message}\n${details.stack ?? ''}`.trim()
    }
    if (typeof details === 'string') return details
    try {
      return JSON.stringify(details)
    } catch {
      if (
        typeof details === 'number' ||
        typeof details === 'boolean' ||
        typeof details === 'bigint' ||
        typeof details === 'symbol'
      ) {
        return String(details)
      }
      return `[Unserializable ${typeof details}]`
    }
  }

  private async pruneExpiredLogs(): Promise<void> {
    try {
      await mkdir(this.logsDirectory, { recursive: true })
      this.directoryReady = true
      const entries = await readdir(this.logsDirectory, { withFileTypes: true })
      const now = Date.now()
      await Promise.all(
        entries.map(async (entry) => {
          if (!entry.isFile()) return
          if (!entry.name.startsWith('app.') && !entry.name.startsWith('app-error.')) return
          const retentionDays = entry.name.startsWith('app-error.')
            ? ERROR_RETENTION_DAYS
            : GENERAL_RETENTION_DAYS
          const createdAt = this.parseLogDate(entry.name)
          if (createdAt !== null && now - createdAt > retentionDays * 86_400_000) {
            await unlink(join(this.logsDirectory, entry.name))
          }
        }),
      )
    } catch (error) {
      this.warn('Logger', 'Could not prune expired logs.', error)
    }
  }

  private parseLogDate(name: string): number | null {
    const match = /^(?:app|app-error)\.(\d{4})-(\d{2})-(\d{2})\.log(?:\.(?:\d+|old))?$/.exec(name)
    if (!match) return null
    const [, year, month, day] = match
    const timestamp = new Date(Number(year), Number(month) - 1, Number(day)).getTime()
    return Number.isNaN(timestamp) ? null : timestamp
  }
}
