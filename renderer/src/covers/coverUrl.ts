/**
 * 封面地址 → 宿主封面缓存地址。
 *
 * 为什么要有这一层：封面来自站点 CDN，地址会失效（YouTube 缩略图的 `sqp` / `rs` 签名过期后 403），
 * 浏览器 HTTP 缓存又按 URL 命中，换一次签名就用不上了。所以把地址交给宿主，
 * 由它下载一次、按内容哈希存到数据目录（`covers\`），之后 `<img>` 读的是本地文件：
 * 重启后、离线时、签名过期后都还能显示上次那首歌的封面。
 *
 * 约定（和 host/CoverCache.cs 对齐）：
 *   - 只改写 http(s) 地址；`file:` / `app:` / `data:` 原样返回，交给浏览器自己加载；
 *   - 原始地址进 `?u=` 查询串，宿主解码后自己规范化（去掉 YouTube 的过期签名参数）；
 *   - 缓存失败时宿主回 404，`CoverImage.vue` 会退回这里的原始地址，表现和没有缓存时一致。
 */
export const COVER_URL_PREFIX = 'cover://media/?u='

export function coverUrl(remote: string | undefined | null): string {
  const url = (remote ?? '').trim()
  if (!url) return ''
  if (!/^https?:/i.test(url)) return url
  return COVER_URL_PREFIX + encodeURIComponent(url)
}
