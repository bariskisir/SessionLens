import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SettingsStore } from '../src/main/settings/SettingsStore'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('SettingsStore', () => {
  it('initializes, probes credentials on missing file, and serializes concurrent updates', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sessionlens-store-'))
    tempDirs.push(dir)
    await writeFile(join(dir, 'stale.tmp'), 'old', 'utf8')

    const store = new SettingsStore(dir, async () => ['antigravity'])
    await store.initialize()

    const initial = await store.loadSettings()
    expect(initial.providers.find((provider) => provider.id === 'antigravity')?.enabled).toBe(true)

    const [a, b, c] = await Promise.all([
      store.updateSettings({ theme: 'dark' }),
      store.updateSettings({ uiLanguage: 'tr' }),
      store.updateSettings({ accentColor: 'purple' }),
    ])
    expect(a.theme).toBe('dark')
    expect(b.theme).toBe('dark')
    expect(b.uiLanguage).toBe('tr')
    expect(c.accentColor).toBe('purple')

    const reloaded = await store.loadSettings()
    expect(reloaded.theme).toBe('dark')
    expect(reloaded.uiLanguage).toBe('tr')
    expect(reloaded.accentColor).toBe('purple')

    reloaded.theme = 'light'
    const fromCache = await store.loadSettings()
    expect(fromCache.theme).toBe('dark')

    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({ ...fromCache, theme: 'light' }, null, 2),
      'utf8',
    )
    const invalidated = await store.loadSettings()
    expect(invalidated.theme).toBe('light')
  })
})
