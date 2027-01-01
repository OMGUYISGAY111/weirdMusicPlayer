import { decodeArtwork } from './artwork'

async function readArtworkPixels(url: string, el: HTMLCanvasElement, limit: number) {
  const image = await decodeArtwork(url, true)
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight))
  el.width = Math.max(1, Math.round(image.naturalWidth * scale))
  el.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.drawImage(image, 0, 0, el.width, el.height)
  return { source: ctx.getImageData(0, 0, el.width, el.height), ctx }
}

// 灰度写回红色通道，保留 alpha 供命中和绘制共用。
export async function readPixels(url: string, el: HTMLCanvasElement, grayMap = true, limit = 1024) {
  const result = await readArtworkPixels(url, el, limit)
  if (!result) return
  const { source } = result
  const data = source.data
  let min = 255, max = 0
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const gray = Math.round((data[i] + data[i + 1] + data[i + 2]) / 3)
    data[i] = gray
    min = Math.min(min, gray)
    max = Math.max(max, gray)
  }
  if (grayMap && min >= max) return
  return result
}

export function sampleGray({ width, height, data }: ImageData, x: number, y: number) {
  if (x < 0 || y < 0 || x >= 1 || y >= 1) return
  const i = 4 * (Math.floor(y * height) * width + Math.floor(x * width))
  if (data[i + 3]) return data[i] / 255
}

// 透明孔交给下层控件。把每行连续的实心像素合并成一条 SVG 路径。
export function alphaPath({ width, height, data }: ImageData, rgb?: number) {
  function matches(i: number) {
    return data[i + 3] && (rgb === undefined || ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) === rgb)
  }
  let path = ''
  let runs = 0
  for (let y = 0; y < height; y++) {
    let x = 0
    while (x < width) {
      if (!matches((y * width + x) * 4)) { x++; continue }
      // 与 256 × 256 连续输入的最大分段数一致，避免噪点图生成巨型路径。
      if (++runs > 32768) return ''
      const start = x++
      while (x < width && matches((y * width + x) * 4)) x++
      path += `M${start} ${y}H${x}v1H${start}Z`
    }
  }
  return path
}

// 一张色图常由多个按钮共用。按原始分辨率读取一次，避免缩放插值改变颜色，不常驻像素。
const loading = new Map<string, Promise<ImageData | undefined>>()
export async function hitPath(url: string, color: string) {
  let pending = loading.get(url)
  if (!pending) {
    pending = readArtworkPixels(url, document.createElement('canvas'), Infinity)
      .then(result => result?.source).finally(() => loading.delete(url))
    loading.set(url, pending)
  }
  const pixels = await pending
  if (!pixels) return
  return {
    path: alphaPath(pixels, parseInt(color.slice(1), 16)),
    transform: `scale(${1 / pixels.width} ${1 / pixels.height})`,
  }
}
