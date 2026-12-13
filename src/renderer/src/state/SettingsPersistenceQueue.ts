import type { AppSettings, AppSettingsPatch } from '@shared/types'

type PersistSettings = (patch: AppSettingsPatch) => Promise<AppSettings>

export class SettingsPersistenceQueue {
  private tail: Promise<AppSettings | null> = Promise.resolve(null)

  public enqueue(patch: AppSettingsPatch, persist: PersistSettings): Promise<AppSettings> {
    const operation = this.tail.then(() => persist(patch))
    this.tail = operation.catch(() => null)
    return operation
  }
}
