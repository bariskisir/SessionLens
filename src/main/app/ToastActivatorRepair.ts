import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { AppLogger } from '../logging/Logger'

const execFileAsync = promisify(execFile)

const ACTIVATOR_LABEL = 'Electron Notification Activator'
const CLSID_ROOT = 'HKCU\\Software\\Classes\\CLSID'

export const parseActivatorClsids = (output: string): string[] => {
  const ids = new Set<string>()
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/HKEY_CURRENT_USER\\Software\\Classes\\CLSID\\(\{[0-9a-f-]{36}\})/i)
    if (match?.[1]) ids.add(match[1].toUpperCase())
  }
  return [...ids]
}

export const parseLocalServerValue = (output: string): string | null => {
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s+\(Default\)\s+REG_SZ\s+(.+)$/)
    if (match?.[1] !== undefined) return match[1].trim()
  }
  return null
}

export const buildLocalServerCommand = (execPath: string, appPath: string): string =>
  `"${execPath}" "${appPath}"`

export const repairToastActivatorLaunchPaths = async (logger: AppLogger): Promise<void> => {
  const execPath = process.execPath
  for (const delayMs of [0, 1_200, 3_000]) {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    try {
      const { stdout } = await execFileAsync(
        'reg.exe',
        ['query', CLSID_ROOT, '/f', ACTIVATOR_LABEL, '/d', '/s'],
        { windowsHide: true },
      )
      for (const clsid of parseActivatorClsids(stdout)) {
        const key = `${CLSID_ROOT}\\${clsid}\\LocalServer32`
        const { stdout: valueOut } = await execFileAsync('reg.exe', ['query', key, '/ve'], {
          windowsHide: true,
        })
        const current = parseLocalServerValue(valueOut)
        if (!current || current.toLowerCase() !== execPath.toLowerCase()) continue
        await execFileAsync(
          'reg.exe',
          ['add', key, '/ve', '/d', buildLocalServerCommand(execPath, app.getAppPath()), '/f'],
          { windowsHide: true },
        )
        logger.info('ToastActivatorRepair', 'Toast activator launch path repaired.', { clsid })
      }
    } catch (error) {
      logger.warn('ToastActivatorRepair', 'Toast activator repair failed.', error)
    }
  }
}
