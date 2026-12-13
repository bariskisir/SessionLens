import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pathsMatch = (candidate: string, trusted: string): boolean => {
  const candidatePath = resolve(candidate)
  const trustedPath = resolve(trusted)
  return process.platform === 'win32'
    ? candidatePath.toLowerCase() === trustedPath.toLowerCase()
    : candidatePath === trustedPath
}

export const isTrustedRendererNavigation = (
  candidateUrl: string,
  packagedRendererPath: string,
  developmentUrl?: string,
): boolean => {
  try {
    const candidate = new URL(candidateUrl)
    if (developmentUrl) {
      const trustedDevelopmentUrl = new URL(developmentUrl)
      return (
        (candidate.protocol === 'http:' || candidate.protocol === 'https:') &&
        candidate.origin === trustedDevelopmentUrl.origin
      )
    }
    return (
      candidate.protocol === 'file:' && pathsMatch(fileURLToPath(candidate), packagedRendererPath)
    )
  } catch {
    return false
  }
}
