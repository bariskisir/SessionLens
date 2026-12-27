import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { platform } from 'node:os'
import type * as KoffiNamespace from 'koffi'
import type { AuthStore } from '../../core/FileAuthStore'
import { isRecord } from '../../core/Json'

export interface AntigravityAuth {
  accessToken: string
  refreshToken?: string | null | undefined
  expiry?: string | null | undefined
  idToken?: string | null | undefined
}

export interface WindowsCredentialBackend {
  read(target: string): string | null
  write(target: string, secret: string): boolean
}

const CREDENTIAL_TARGET = 'gemini:antigravity'
const CRED_TYPE_GENERIC = 1
const CRED_PERSIST_ENTERPRISE = 3
const COMMAND_TIMEOUT_MS = 5_000

const parseExpiry = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.trim() === '') return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : value
}

const parseAuth = (json: string): AntigravityAuth | null => {
  try {
    const file: unknown = JSON.parse(json)
    if (!isRecord(file)) return null
    const token = file.token
    if (!isRecord(token)) return null
    const accessToken = token.access_token
    if (typeof accessToken !== 'string' || accessToken.trim() === '') return null
    return {
      accessToken,
      refreshToken: typeof token.refresh_token === 'string' ? token.refresh_token : null,
      expiry: parseExpiry(token.expiry),
      idToken: typeof token.id_token === 'string' ? token.id_token : null,
    }
  } catch {
    return null
  }
}

const serializeAuth = (auth: AntigravityAuth): string => {
  const token: Record<string, string> = {
    access_token: auth.accessToken,
    token_type: 'Bearer',
  }
  if (auth.refreshToken) token.refresh_token = auth.refreshToken
  if (auth.expiry) token.expiry = auth.expiry
  if (auth.idToken) token.id_token = auth.idToken
  return JSON.stringify({ token, auth_method: 'consumer' })
}

export const decodeWindowsCredentialBlob = (bytes: Uint8Array): string => {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text =
    bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe
      ? buffer.subarray(2).toString('utf16le')
      : buffer.toString('utf8')
  return text.replace(/\0+$/g, '')
}

type CredReadWFn = (
  targetName: string,
  type: number,
  flags: number,
  credentialOut: unknown[],
) => number
type CredWriteWFn = (credential: Record<string, unknown>, flags: number) => number
type CredFreeFn = (buffer: unknown) => void

interface DecodedCredential {
  CredentialBlobSize: number
  CredentialBlob: unknown
}

let cachedWindowsBackend: WindowsCredentialBackend | null | undefined

const createKoffiWindowsCredentialBackend = (): WindowsCredentialBackend => {
  const requireFn = createRequire(__filename)
  const koffi = requireFn('koffi') as typeof KoffiNamespace

  const fileTimeStruct = koffi.struct('SessionLensWin32FileTime', {
    dwLowDateTime: 'uint32',
    dwHighDateTime: 'uint32',
  })

  const credentialReadStruct = koffi.struct('SessionLensCredentialReadW', {
    Flags: 'uint32',
    Type: 'uint32',
    TargetName: 'void *',
    Comment: 'void *',
    LastWritten: fileTimeStruct,
    CredentialBlobSize: 'uint32',
    CredentialBlob: 'void *',
    Persist: 'uint32',
    AttributeCount: 'uint32',
    Attributes: 'void *',
    TargetAlias: 'void *',
    UserName: 'void *',
  })

  const credentialWriteStruct = koffi.struct('SessionLensCredentialWriteW', {
    Flags: 'uint32',
    Type: 'uint32',
    TargetName: 'str16',
    Comment: 'str16',
    LastWritten: fileTimeStruct,
    CredentialBlobSize: 'uint32',
    CredentialBlob: 'uint8 *',
    Persist: 'uint32',
    AttributeCount: 'uint32',
    Attributes: 'void *',
    TargetAlias: 'str16',
    UserName: 'str16',
  })

  const advapi32 = koffi.load('advapi32.dll')

  const credReadW = advapi32.func('__stdcall', 'CredReadW', 'int', [
    'str16',
    'uint32',
    'uint32',
    '_Out_ void **',
  ]) as unknown as CredReadWFn

  const credWriteW = advapi32.func('__stdcall', 'CredWriteW', 'int', [
    koffi.pointer(credentialWriteStruct),
    'uint32',
  ]) as unknown as CredWriteWFn

  const credFree = advapi32.func('__stdcall', 'CredFree', 'void', [
    'void *',
  ]) as unknown as CredFreeFn

  return {
    read: (target: string): string | null => {
      const ptrOut: unknown[] = [null]
      if (credReadW(target, CRED_TYPE_GENERIC, 0, ptrOut) === 0 || !ptrOut[0]) return null
      const credentialPtr = ptrOut[0]
      try {
        const credential = koffi.decode(credentialPtr, credentialReadStruct) as DecodedCredential
        if (credential.CredentialBlobSize <= 0 || !credential.CredentialBlob) return null
        const rawBytes = koffi.decode(
          credential.CredentialBlob,
          'uint8',
          credential.CredentialBlobSize,
        ) as Uint8Array | number[]
        const bytes = rawBytes instanceof Uint8Array ? rawBytes : Uint8Array.from(rawBytes)
        const decoded = decodeWindowsCredentialBlob(bytes).trim()
        return decoded === '' ? null : decoded
      } finally {
        credFree(credentialPtr)
      }
    },
    write: (target: string, secret: string): boolean => {
      const bytes = Buffer.from(secret, 'utf8')
      return (
        credWriteW(
          {
            Flags: 0,
            Type: CRED_TYPE_GENERIC,
            TargetName: target,
            Comment: null,
            LastWritten: { dwLowDateTime: 0, dwHighDateTime: 0 },
            CredentialBlobSize: bytes.length,
            CredentialBlob: bytes,
            Persist: CRED_PERSIST_ENTERPRISE,
            AttributeCount: 0,
            Attributes: null,
            TargetAlias: null,
            UserName: '',
          },
          0,
        ) !== 0
      )
    },
  }
}

const getWindowsCredentialBackend = (): WindowsCredentialBackend | null => {
  if (cachedWindowsBackend !== undefined) return cachedWindowsBackend
  try {
    cachedWindowsBackend = createKoffiWindowsCredentialBackend()
  } catch {
    cachedWindowsBackend = null
  }
  return cachedWindowsBackend
}

const runProcess = (file: string, args: string[], input?: string): Promise<string | null> =>
  new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      { timeout: COMMAND_TIMEOUT_MS, windowsHide: true },
      (error, stdout) => {
        if (error || stdout.trim() === '') {
          resolve(null)
          return
        }
        resolve(stdout.trim())
      },
    )
    if (input !== undefined) {
      child.stdin?.write(input)
      child.stdin?.end()
    }
  })

export class AntigravityAuthStore implements AuthStore<AntigravityAuth> {
  public constructor(private readonly windowsBackend?: WindowsCredentialBackend | null) {}

  public async read(): Promise<AntigravityAuth | null> {
    try {
      const json = await this.readRaw()
      return json !== null ? parseAuth(json) : null
    } catch {
      return null
    }
  }

  public async save(auth: AntigravityAuth): Promise<void> {
    try {
      await this.writeRaw(serializeAuth(auth))
    } catch {
      return
    }
  }

  private async readRaw(): Promise<string | null> {
    const currentPlatform = platform()
    if (currentPlatform === 'win32') {
      const backend =
        this.windowsBackend !== undefined ? this.windowsBackend : getWindowsCredentialBackend()
      return backend ? backend.read(CREDENTIAL_TARGET) : null
    }
    if (currentPlatform === 'darwin') {
      return runProcess('security', [
        'find-generic-password',
        '-s',
        CREDENTIAL_TARGET,
        '-a',
        'antigravity',
        '-w',
      ])
    }
    return runProcess('secret-tool', [
      'lookup',
      'application',
      'antigravity',
      'target',
      CREDENTIAL_TARGET,
    ])
  }

  private async writeRaw(json: string): Promise<void> {
    const currentPlatform = platform()
    if (currentPlatform === 'win32') {
      const backend =
        this.windowsBackend !== undefined ? this.windowsBackend : getWindowsCredentialBackend()
      backend?.write(CREDENTIAL_TARGET, json)
      return
    }
    if (currentPlatform === 'darwin') {
      await runProcess('security', ['delete-generic-password', '-s', CREDENTIAL_TARGET]).catch(
        () => null,
      )
      await runProcess('security', [
        'add-generic-password',
        '-s',
        CREDENTIAL_TARGET,
        '-a',
        'antigravity',
        '-w',
        json,
        '-U',
      ])
      return
    }
    await runProcess(
      'secret-tool',
      [
        'store',
        `--label=${CREDENTIAL_TARGET}`,
        'application',
        'antigravity',
        'target',
        CREDENTIAL_TARGET,
      ],
      json,
    )
  }
}
