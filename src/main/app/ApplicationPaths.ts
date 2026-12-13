import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '@shared/appInfo'
import { app } from 'electron'

export interface ApplicationPaths {
  applicationDataRoot: string
  dataRoot: string
  logsRoot: string
  runtimeRoot: string
}

export const configureApplicationPaths = (): ApplicationPaths => {
  const applicationDataRoot = join(app.getPath('appData'), APP_NAME)
  const dataRoot = join(applicationDataRoot, 'Data')
  const logsRoot = join(applicationDataRoot, 'Logs')
  const runtimeRoot = join(applicationDataRoot, 'Runtime')

  for (const directory of [applicationDataRoot, dataRoot, logsRoot, runtimeRoot]) {
    mkdirSync(directory, { recursive: true })
  }

  app.setPath('userData', runtimeRoot)
  app.setAppLogsPath(logsRoot)

  return { applicationDataRoot, dataRoot, logsRoot, runtimeRoot }
}
