/** 宿主没有「写剪贴板」接口，优先用 navigator.clipboard，再退回 execCommand */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 非安全上下文 / 没权限：继续走兼容方案
  }

  const area = document.createElement('textarea')
  try {
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    // 原生模态框打开时，框外的元素不能获得焦点或选区。
    const parent = document.querySelector('dialog:modal') ?? document.body
    parent.appendChild(area)
    area.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
  }
}
