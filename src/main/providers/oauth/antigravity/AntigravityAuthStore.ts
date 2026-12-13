import { execFile } from 'node:child_process'
import { platform } from 'node:os'
import type { AuthStore } from '../../core/FileAuthStore'
import { isRecord } from '../../core/Json'

export interface AntigravityAuth {
  accessToken: string
  refreshToken?: string | null | undefined
  expiry?: string | null | undefined
  idToken?: string | null | undefined
}

const CREDENTIAL_TARGET = 'gemini:antigravity'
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

const readWindowsCredential = async (): Promise<string | null> => {
  const csharp = [
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class SessionLensCredMan {',
    '  [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]',
    '  public static extern bool CredRead(string target, int type, int flags, out IntPtr credential);',
    '  [DllImport("advapi32.dll", SetLastError=true)]',
    '  public static extern bool CredFree(IntPtr credential);',
    '}',
  ]
    .join('\n')
    .replace(/'/g, "''")
  const script = [
    `Add-Type -TypeDefinition '${csharp}'`,
    '$ptr = [IntPtr]::Zero',
    `if ([SessionLensCredMan]::CredRead("${CREDENTIAL_TARGET.replace(/"/g, '""')}", 1, 0, [ref]$ptr)) {`,
    '  try {',
    '    $is64 = [IntPtr]::Size -eq 8',
    '    $blobSizeOffset = $(if ($is64) { 32 } else { 24 })',
    '    $blobPtrOffset = $(if ($is64) { 40 } else { 28 })',
    '    $blobSize = [System.Runtime.InteropServices.Marshal]::ReadInt32($ptr, $blobSizeOffset)',
    '    $blobPtr = [System.Runtime.InteropServices.Marshal]::ReadIntPtr($ptr, $blobPtrOffset)',
    '    if ($blobSize -gt 0 -and $blobPtr -ne [IntPtr]::Zero) {',
    '      $bytes = New-Object byte[] $blobSize',
    '      [System.Runtime.InteropServices.Marshal]::Copy($blobPtr, $bytes, 0, $blobSize)',
    '      if ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) {',
    '        Write-Output ([System.Text.Encoding]::Unicode.GetString($bytes).TrimEnd([char]0))',
    '      } else {',
    '        Write-Output ([System.Text.Encoding]::UTF8.GetString($bytes).TrimEnd([char]0))',
    '      }',
    '    }',
    '  } finally {',
    '    [void][SessionLensCredMan]::CredFree($ptr)',
    '  }',
    '}',
  ].join('\n')
  return runProcess('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
}

const writeWindowsCredential = async (json: string): Promise<boolean> => {
  const escapedJson = json.replace(/`/g, '``').replace(/'/g, "''")
  const csharp = [
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class SessionLensCredManWrite {',
    '  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]',
    '  public struct CREDENTIAL {',
    '    public uint Flags;',
    '    public uint Type;',
    '    public IntPtr TargetName;',
    '    public IntPtr Comment;',
    '    public long LastWritten;',
    '    public uint CredentialBlobSize;',
    '    public IntPtr CredentialBlob;',
    '    public uint Persist;',
    '    public uint AttributeCount;',
    '    public IntPtr Attributes;',
    '    public IntPtr TargetAlias;',
    '    public IntPtr UserName;',
    '  }',
    '  [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]',
    '  public static extern bool CredWrite(ref CREDENTIAL credential, uint flags);',
    '  [DllImport("advapi32.dll", SetLastError=true)]',
    '  public static extern bool CredFree(IntPtr credential);',
    '}',
  ]
    .join('\n')
    .replace(/'/g, "''")
  const script = [
    `Add-Type -TypeDefinition '${csharp}'`,
    `$json = '${escapedJson}'`,
    '$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)',
    '$cred = New-Object SessionLensCredManWrite+CREDENTIAL',
    '$cred.Type = 1',
    `$cred.TargetName = [System.Runtime.InteropServices.Marshal]::StringToCoTaskMemUni("${CREDENTIAL_TARGET.replace(/"/g, '""')}")`,
    '$cred.CredentialBlobSize = [uint32]$bytes.Length',
    '$cred.CredentialBlob = [System.Runtime.InteropServices.Marshal]::AllocCoTaskMem($bytes.Length)',
    '$cred.Persist = 3',
    '$cred.UserName = [System.Runtime.InteropServices.Marshal]::StringToCoTaskMemUni("")',
    '[System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $cred.CredentialBlob, $bytes.Length)',
    'try {',
    '  $ok = [SessionLensCredManWrite]::CredWrite([ref]$cred, 0)',
    '  if ($ok) { Write-Output "ok" }',
    '} finally {',
    '  [System.Runtime.InteropServices.Marshal]::FreeCoTaskMem($cred.TargetName)',
    '  [System.Runtime.InteropServices.Marshal]::FreeCoTaskMem($cred.CredentialBlob)',
    '  [System.Runtime.InteropServices.Marshal]::FreeCoTaskMem($cred.UserName)',
    '}',
  ].join('\n')
  const result = await runProcess('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ])
  return result === 'ok'
}

export class AntigravityAuthStore implements AuthStore<AntigravityAuth> {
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
    if (currentPlatform === 'win32') return readWindowsCredential()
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
      await writeWindowsCredential(json)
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
