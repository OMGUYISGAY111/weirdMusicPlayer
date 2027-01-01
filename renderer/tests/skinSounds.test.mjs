import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { layoutDocument, editSection } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
const { parseSkinFolders } = await vite.ssrLoadModule('/src/skins/external.ts')
const ini = '[Window]\nWidth=320\nHeight=100\n[Play]\n'
const key = 'assets/ui/click.wav'
const url = 'skin://images/' + 'a'.repeat(64) + '.wav'

test('交互音效由布局编辑器回写，拒绝路径穿越、外部地址和其他文件类型', () => {
  const saved = editSection(layoutDocument(ini), 'play', { ClickSound: key })
  assert.equal(layoutDocument(saved).layout.items[0].sounds.ClickSound, key)
  for (const path of ['../click.wav', 'assets/../click.wav', 'https://example.org/click.wav', 'assets/click.mp3'])
    assert.throws(() => layoutDocument(ini + 'ClickSound=' + path), /WAV/)
})

test('只接受宿主快照中的音效，音效失效时仍能使用皮肤', () => {
  for (const address of [url, 'https://example.org/click.wav', 'skin://images/click.wav', undefined]) {
    const folder = { name: 'test', ini: ini + 'ClickSound=' + key, assets: {}, sounds: address && { [key]: address } }
    const { definitions, issues } = parseSkinFolders({ folders: [folder], warnings: [] })
    assert.equal(definitions.length, 1)
    assert.equal(definitions[0].source.sounds?.[key], address === url ? url : undefined)
    assert.equal(issues.some(message => message.includes('找不到音效')), address !== url)
  }
})
