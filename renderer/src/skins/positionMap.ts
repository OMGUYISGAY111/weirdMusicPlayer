import { decodeArtwork } from './artwork'

// 灰度写回红色通道，保留 alpha 供命中和绘制共用。
export async function readPixels(url: string, el: HTMLCanvasElement, grayMap = true, limit = 1024) {
  const image = await decodeArtwork(url, true)
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight))
  el.width = Math.max(1, Math.round(image.naturalWidth * scale))
  el.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.drawImage(image, 0, 0, el.width, el.height)
  const source = ctx.getImageData(0, 0, el.width, el.height)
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
  return { source, ctx }
}

export function sampleGray({ width, height, data }: ImageData, x: number, y: number) {
  if (x < 0 || y < 0 || x >= 1 || y >= 1) return
  const i = 4 * (Math.floor(y * height) * width + Math.floor(x * width))
  if (data[i + 3]) return data[i] / 255
}

// 透明孔交给下层控件。把每行连续的实心像素合并成一条 SVG 路径。
export function alphaPath({ width, height, data }: ImageData) {
  let path = ''
  for (let y = 0; y < height; y++) {
    let x = 0
    while (x < width) {
      if (!data[(y * width + x) * 4 + 3]) { x++; continue }
      const start = x++
      while (x < width && data[(y * width + x) * 4 + 3]) x++
      path += `M${start} ${y}H${x}v1H${start}Z`
    }
  }
  return path
}
