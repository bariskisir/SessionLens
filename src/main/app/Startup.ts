import type { App } from 'electron'

export const START_HIDDEN_ARGUMENT = '--hidden'

const EMBEDDING_ARGUMENTS = ['-Embedding', '/Embedding']

type LoginItemRegistrar = Pick<App, 'isPackaged' | 'setLoginItemSettings'>
type LoginItemSettings = Parameters<App['setLoginItemSettings']>[0]

export const configureStartOnLogin = (
  registrar: LoginItemRegistrar,
  platform: NodeJS.Platform,
  enabled: boolean,
): void => {
  if (!registrar.isPackaged || platform === 'linux') return
  const settings: LoginItemSettings = {
    openAtLogin: enabled,
    ...(platform === 'win32' ? { args: [START_HIDDEN_ARGUMENT] } : {}),
  }
  registrar.setLoginItemSettings(settings)
}

export const isHiddenStartupLaunch = (argv: readonly string[]): boolean =>
  argv.includes(START_HIDDEN_ARGUMENT) || EMBEDDING_ARGUMENTS.some((arg) => argv.includes(arg))
