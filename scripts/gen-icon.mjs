// 生成 ExeForge 工具图标 build/icon.png(512×512)
// 无第三方依赖:手写 PNG 编码(IHDR/IDAT/IEND + CRC32 + zlib deflate)
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SIZE = 512
const CELL = SIZE / 16 // 16×16 设计网格

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outFile = join(root, 'build', 'icon.png')

// ---- 调色板 ----
const BG_TOP = [0x23, 0x2a, 0x36]
const BG_BOTTOM = [0x14, 0x18, 0x20]
const LIGHT = [0xe8, 0xec, 0xf2]
const ORANGE = [0xf2, 0x8b, 0x30]

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t)
}

// 像素艺术:16×16 网格上的"包装箱 + 下落箭头"
function glyphColor(gx, gy) {
  // 箭头:杆 y1-2,箭头 y3-5 逐行收窄
  if (gx >= 7 && gx <= 8 && gy >= 1 && gy <= 2) return ORANGE
  if (gy === 3 && gx >= 5 && gx <= 10) return ORANGE
  if (gy === 4 && gx >= 6 && gx <= 9) return ORANGE
  if (gy === 5 && gx >= 7 && gx <= 8) return ORANGE
  // 箱子:外框 (2,6)-(13,13)
  const inH = gy >= 6 && gy <= 13
  const inV = gx >= 2 && gx <= 13
  if (inH && inV && (gx === 2 || gx === 13 || gy === 6 || gy === 13)) return LIGHT
  // 箱内两条竖隔线
  if (gy >= 8 && gy <= 11 && (gx === 6 || gx === 9)) return LIGHT
  return null
}

function inRoundedRect(x, y, size, radius) {
  const cx = Math.min(x, size - 1 - x)
  const cy = Math.min(y, size - 1 - y)
  if (cx >= radius || cy >= radius) return true
  const dx = radius - 1 - cx
  const dy = radius - 1 - cy
  return dx * dx + dy * dy <= radius * radius
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1))
let off = 0
for (let y = 0; y < SIZE; y++) {
  raw[off++] = 0 // filter: None
  const t = y / (SIZE - 1)
  const bg = [lerp(BG_TOP[0], BG_BOTTOM[0], t), lerp(BG_TOP[1], BG_BOTTOM[1], t), lerp(BG_TOP[2], BG_BOTTOM[2], t)]
  for (let x = 0; x < SIZE; x++) {
    let rgba
    if (!inRoundedRect(x, y, SIZE, 96)) {
      rgba = [0, 0, 0, 0]
    } else {
      const g = glyphColor(x / CELL | 0, y / CELL | 0)
      rgba = g ? [g[0], g[1], g[2], 255] : [bg[0], bg[1], bg[2], 255]
    }
    raw[off++] = rgba[0]
    raw[off++] = rgba[1]
    raw[off++] = rgba[2]
    raw[off++] = rgba[3]
  }
}

// ---- CRC32 ----
const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // color type: RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])

mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, png)
console.log(`icon written: ${outFile} (${png.length} bytes)`)
