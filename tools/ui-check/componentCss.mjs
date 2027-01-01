// 在 Chromium 中用真实 CSSOM 走保存、包校验、重命名、重新解析的完整链。
export async function checkComponentCss(pictures) {
  const { captureTemplate, parseTemplate, insertTemplate } = await import('/src/skins/editor/componentTemplates.ts')
  const { makePackage, inspectPackage } = await import('/src/skins/editor/componentPackage.ts')
  const { layoutDocument } = await import('/src/skins/layoutEdit.ts')
  const { artVariable, compileSkinCss } = await import('/src/skins/skinCss.ts')
  const base = '[Window]\nWidth=640\nHeight=180\n[Play]\n[Container.a]\nWidth=60\nHeight=60\n[Shape.dot]\nParent=a\nWidth=20\nHeight=20'
  const doc = layoutDocument(base)
  const key = 'assets/灯_a/frame'
  const css = `
    @keyframes glow { to { opacity: 0.4 } }
    @keyframes unused { to { opacity: 0.1 } }
    .skin, [data-part="play"] { color: yellow }
    [data-part="shape.dot"], [data-part="play"] { animation: glow 1s infinite; rotate: 8deg }
    [data-state="playing"] [data-part="container.a"]:hover::before {
      content: "";
      background-image: var(${artVariable(key)}), var(--mp-art-art-1);
      opacity: var(--mp-beat);
      position: fixed;
    }`
  const ini = captureTemplate(doc, doc.layout.items[1], css)
  if (!ini.includes('ComponentCss=') || /yellow|play"|position:|unused/.test(ini)) throw Error('混入全局样式或禁用的声明')
  const pack = await makePackage({ name: '光点', ini }, { ...pictures, [key]: pictures['art-2'] }, {})
  const { template } = inspectPackage(JSON.parse(JSON.stringify(pack)), {})
  if (template.images.size !== 2 || !template.images.has(key)) throw Error('漏掉仅由 CSS 引用的图片')
  const first = insertTemplate(doc, undefined, {}, template, pack.pictures)
  const next = layoutDocument(first.text)
  const second = insertTemplate(next, undefined, first.additions, template, pack.pictures)
  const restored = layoutDocument(second.text)
  const style = restored.layout.componentCss
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(style)
  const frames = Array.from(sheet.cssRules).filter(r => r instanceof CSSKeyframesRule)
  if (frames.length !== 2 || frames[0].name === frames[1].name ||
    !style.includes('shape.dot-1') || !style.includes('shape.dot-2') || style.includes('shape.dot"') ||
    !style.includes('data-state="playing"') || !style.includes(':hover::before') || !style.includes('content:""') ||
    !style.includes('var(--mp-beat)') || ![1, 2, 3, 4].every(i => style.includes('var(--mp-art-art-' + i + ')')) ||
    !style.includes('prefers-reduced-motion')) throw Error('丢失层级、动画、伪元素或变量 ' + style)
  const copy = captureTemplate(restored, restored.layout.items.find(p => p.key === second.key))
  if (!parseTemplate(copy, true).layout.componentCss || copy.includes('shape.dot-1')) throw Error('二次提取污染其他实例')
  const outside = layoutDocument(base + '\nComponentCss=[data-part="play"] {opacity: 0}')
  if (outside.layout.componentCss) throw Error('越界作用于组件外的播放键')
  const unsafe = ini.replace('rotate:8deg', 'rotate:8deg;filter:url(https://invalid.example/)')
  let rejected = false
  try { inspectPackage({ ...pack, ini: unsafe }, {}) } catch { rejected = true }
  if (!rejected || !compileSkinCss(css, () => {}).includes('yellow')) throw Error('组件校验或旧皮肤样式异常')
  return true
}
