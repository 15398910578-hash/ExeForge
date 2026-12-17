// 读取 PNG 头部(IHDR)获取尺寸,用于校验图标 ≥256×256。不做格式转换。
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

export function validateIconPng(buf: Buffer): { width: number; height: number } {
  const size = pngSize(buf)
  if (!size) throw new Error('不是有效的 PNG 文件')
  if (size.width < 256 || size.height < 256) {
    throw new Error(`图标尺寸 ${size.width}×${size.height} 不足 256×256,请提供 256×256 以上的 PNG`)
  }
  return size
}
