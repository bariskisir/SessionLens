import { deflateSync } from 'node:zlib'
import type { IconBar } from './IconLayout'

export const TRAY_ICON_SIZE = 32

const PLATE_INSET = 2
const BAR_LEFT = 4
const BAR_RIGHT = TRAY_ICON_SIZE - 4
const BAR_WIDTH = BAR_RIGHT - BAR_LEFT
const CONTENT_TOP = 6
const CONTENT_BOTTOM = TRAY_ICON_SIZE - 6
const CONTENT_HEIGHT = CONTENT_BOTTOM - CONTENT_TOP
const SEP_SAME_PROVIDER = 1
const SEP_CROSS_PROVIDER = 2

const PLATE_RGB: readonly [number, number, number] = [60, 60, 70]
const TRACK_RGB: readonly [number, number, number] = [80, 80, 90]

type UsageSeverity = 'low' | 'medium' | 'high' | 'critical'

interface BarSpec {
  y: number
  height: number
  usedPercent: number | null
}

const severityForPercent = (percent: number): UsageSeverity => {
  if (percent < 50) return 'low'
  if (percent < 80) return 'medium'
  if (percent < 95) return 'high'
  return 'critical'
}

const SEVERITY_COLORS: Record<UsageSeverity, readonly [number, number, number]> = {
  low: [76, 175, 80],
  medium: [255, 193, 7],
  high: [255, 152, 0],
  critical: [244, 67, 54],
}

const assignBarPositions = (input: IconBar[]): BarSpec[] => {
  const ordered = input.length > 0 ? input : [{ usedPercent: null, weight: 1, provider: 'None' }]
  const count = ordered.length
  const bars: BarSpec[] = []

  let totalSeparator = 0
  for (let i = 0; i < count - 1; i++) {
    const current = ordered[i]
    const next = ordered[i + 1]
    if (!current || !next) break
    totalSeparator += current.provider !== next.provider ? SEP_CROSS_PROVIDER : SEP_SAME_PROVIDER
  }

  const available = Math.max(1, CONTENT_HEIGHT - totalSeparator)
  let totalWeight = ordered.reduce((sum, bar) => sum + bar.weight, 0)
  if (totalWeight <= 0) totalWeight = count

  let y = CONTENT_TOP
  for (let i = 0; i < count; i++) {
    if (y >= CONTENT_BOTTOM) break
    const current = ordered[i]
    if (!current) break
    const isLast = i === count - 1
    const height = isLast
      ? Math.max(1, CONTENT_BOTTOM - y)
      : Math.max(1, Math.round((available * current.weight) / totalWeight))

    bars.push({
      y,
      height: Math.min(height, Math.max(1, CONTENT_BOTTOM - y)),
      usedPercent: current.usedPercent,
    })
    y += height

    const next = ordered[i + 1]
    if (i < count - 1 && next) {
      y += current.provider !== next.provider ? SEP_CROSS_PROVIDER : SEP_SAME_PROVIDER
    }
  }

  const last = bars.at(-1)
  if (last) last.height = Math.max(1, CONTENT_BOTTOM - last.y)

  return bars
}

export const renderTrayPixels = (bars: IconBar[]): Uint8Array => {
  const pixels = new Uint8Array(TRAY_ICON_SIZE * TRAY_ICON_SIZE * 4)
  const put = (x: number, y: number, r: number, g: number, b: number, a: number): void => {
    if (x < 0 || x >= TRAY_ICON_SIZE || y < 0 || y >= TRAY_ICON_SIZE) return
    const index = (y * TRAY_ICON_SIZE + x) * 4
    pixels[index] = r
    pixels[index + 1] = g
    pixels[index + 2] = b
    pixels[index + 3] = a
  }

  for (let y = PLATE_INSET; y < TRAY_ICON_SIZE - PLATE_INSET; y++) {
    for (let x = PLATE_INSET; x < TRAY_ICON_SIZE - PLATE_INSET; x++) {
      put(x, y, PLATE_RGB[0], PLATE_RGB[1], PLATE_RGB[2], 255)
    }
  }

  for (const spec of assignBarPositions(bars)) {
    for (let y = spec.y; y < spec.y + spec.height; y++) {
      for (let x = BAR_LEFT; x < BAR_RIGHT; x++) {
        put(x, y, TRACK_RGB[0], TRACK_RGB[1], TRACK_RGB[2], 255)
      }
    }

    if (spec.usedPercent === null) continue

    const color = SEVERITY_COLORS[severityForPercent(spec.usedPercent)]
    const clamped = Math.min(100, Math.max(0, spec.usedPercent))
    const fillEnd = Math.min(BAR_RIGHT, BAR_LEFT + Math.round((BAR_WIDTH * clamped) / 100))
    for (let y = spec.y; y < spec.y + spec.height; y++) {
      for (let x = BAR_LEFT; x < fillEnd; x++) {
        put(x, y, color[0], color[1], color[2], 255)
      }
    }
  }

  return pixels
}

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

const crc32 = (data: Uint8Array): number => {
  let crc = 0xffffffff
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const EMPTY_BUFFER = Buffer.alloc(0)

const pngChunk = (type: string, data: Uint8Array): Buffer => {
  const chunk = Buffer.allocUnsafe(12 + data.length)
  chunk.writeUInt32BE(data.length, 0)
  chunk.write(type, 4, 4, 'ascii')
  if (data.length > 0) chunk.set(data, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length)
  return chunk
}

export const encodeRgbaPng = (size: number, pixels: Uint8Array): Buffer => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const stride = size * 4
  const raw = Buffer.allocUnsafe((stride + 1) * size)
  const pixelView = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  for (let y = 0; y < size; y++) {
    const rowOffset = y * (stride + 1)
    raw[rowOffset] = 0
    pixelView.copy(raw, rowOffset + 1, y * stride, (y + 1) * stride)
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', EMPTY_BUFFER),
  ])
}

export const renderTrayIconPng = (bars: IconBar[]): Buffer =>
  encodeRgbaPng(TRAY_ICON_SIZE, renderTrayPixels(bars))
