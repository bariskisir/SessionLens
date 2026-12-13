import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isRecord } from './Json'

export interface AuthStore<TAuth> {
  read(): Promise<TAuth | null>
  save(auth: TAuth): Promise<void>
}

const readJsonFile = async (path: string): Promise<Record<string, unknown> | null> => {
  if (!existsSync(path)) return null
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

const writeJsonAtomic = async (path: string, value: unknown): Promise<void> => {
  const directory = dirname(path)
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(temporaryPath, path)
}

export abstract class FileAuthStore<TAuth> implements AuthStore<TAuth> {
  public constructor(protected readonly authFilePath: string) {}

  public async read(): Promise<TAuth | null> {
    const root = await readJsonFile(this.authFilePath)
    if (!root) return null
    return this.extractAuth(root)
  }

  public async save(auth: TAuth): Promise<void> {
    const root = (await readJsonFile(this.authFilePath)) ?? {}
    const updated = this.mergeAuth(root, auth)
    await writeJsonAtomic(this.authFilePath, updated)
  }

  protected abstract extractAuth(root: Record<string, unknown>): TAuth | null

  protected abstract mergeAuth(root: Record<string, unknown>, auth: TAuth): Record<string, unknown>
}
