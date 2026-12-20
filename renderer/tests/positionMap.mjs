import { createApp, h } from 'vue'
import { getActivePinia } from 'pinia'
import AudioPlayer from '../src/components/AudioPlayer.vue'
import { createDemoTone } from '../src/playback/demoTone'
import { useSkinCatalog } from '../src/skins/catalog'
import { parseSkinFolders } from '../src/skins/external'

export async function mount(ini, png) {
  const pinia = getActivePinia()
  const catalog = useSkinCatalog(pinia)
  const { definitions, issues } = parseSkinFolders({ warnings: [], folders: [{
    name: '双弧', ini, assets: { 'art-1': 'skin://images/' + 'a'.repeat(64) },
  }] })
  if (issues.length) throw Error(issues.join('\n'))
  const [skin] = definitions
  skin.assets['art-1'] = png
  await catalog.refresh(async () => definitions)
  const file = createDemoTone(10)
  const root = document.createElement('div')
  root.id = 'arc'
  root.style.cssText = 'position:fixed;left:50px;top:80px;width:480px;z-index:10000'
  document.body.append(root)
  createApp({ render: () => h(AudioPlayer, { file, skin: skin.id }) }).use(pinia).mount(root)
  return () => catalog.refresh(async () => [{ ...skin, assets: {} }])
}
