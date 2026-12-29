// OLIMPO-109: tells whether a screenshot is a single colour (a black or blank screen).
// Plain PNG decoding with node:zlib, so the emulator check needs no npm package.
import { inflateSync } from 'node:zlib'

const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 }

/** Decodes an 8-bit, non-interlaced PNG (what `screencap -p` writes) into RGBA rows. */
export function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG')
  let offset = 8, width = 0, height = 0, colorType = 0, bitDepth = 0, interlace = 0
  const data = []
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('latin1', offset + 4, offset + 8)
    const body = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4)
      bitDepth = body[8]; colorType = body[9]; interlace = body[12]
    } else if (type === 'IDAT') data.push(body)
    else if (type === 'IEND') break
    offset += 12 + length
  }
  const channels = CHANNELS[colorType]
  if (bitDepth !== 8 || !channels || interlace) throw new Error(`unsupported PNG (depth ${bitDepth}, colour type ${colorType}, interlace ${interlace})`)
  const raw = inflateSync(Buffer.concat(data))
  const stride = width * channels
  const pixels = Buffer.alloc(width * height * 4)
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? line[x - channels] : 0
      const up = previous[x]
      const upLeft = x >= channels ? previous[x - channels] : 0
      let add = 0
      if (filter === 1) add = left
      else if (filter === 2) add = up
      else if (filter === 3) add = (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - upLeft, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft)
        add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      }
      line[x] = (line[x] + add) & 255
    }
    for (let x = 0; x < width; x += 1) {
      const from = x * channels, to = (y * width + x) * 4
      if (channels >= 3) { pixels[to] = line[from]; pixels[to + 1] = line[from + 1]; pixels[to + 2] = line[from + 2] }
      else { pixels[to] = pixels[to + 1] = pixels[to + 2] = line[from] }
      pixels[to + 3] = channels === 4 ? line[from + 3] : channels === 2 ? line[from + 1] : 255
    }
    previous = line
  }
  return { width, height, pixels }
}

/** Share of the most common colour and number of distinct colours, sampling every `step`-th pixel. */
export function colorStats(buffer, step = 7) {
  const { width, height, pixels } = decodePng(buffer)
  const counts = new Map()
  let total = 0
  for (let i = 0; i < width * height; i += step) {
    // Close shades count as one colour (4 bits per channel), so noise does not hide a blank screen.
    const key = ((pixels[i * 4] >> 4) << 8) | ((pixels[i * 4 + 1] >> 4) << 4) | (pixels[i * 4 + 2] >> 4)
    counts.set(key, (counts.get(key) ?? 0) + 1)
    total += 1
  }
  const dominant = Math.max(...counts.values())
  return { width, height, dominantShare: dominant / total, colors: counts.size }
}

/** A screen is "one colour" when almost every pixel is the same shade, or there are barely any shades. */
export function isSingleColor(buffer) {
  const { dominantShare, colors } = colorStats(buffer)
  return dominantShare > 0.97 || colors < 6
}
