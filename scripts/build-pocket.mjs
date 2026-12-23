import { compileVerifier, recordings } from '../tools/pocket/build-core.mjs'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { resolve, join, dirname, relative } from 'node:path'
import { build } from 'esbuild'
import { parse, compileScript } from '@vue/compiler-sfc'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
const root = resolve('.'),
  src = join(root, 'tools/pocket'),
  plain = (p) => readFileSync(p, 'utf8')
const source = plain(join(src, 'Pocket.vue'))
const data = 'export default ' + JSON.stringify(recordings()).replaceAll('<', '\\u003c')
const path = join(root, 'dist/pocket')
mkdirSync(path, { recursive: true })
const text = (name, content) => {
  mkdirSync(dirname(name), { recursive: true })
  writeFileSync(name, content)
}
const attr = source
  .replace(/<image\b/g, '<img')
  .replace(/<(\/?)(view|text)\b/g, (_, closing, tag) => '<' + closing + (tag === 'view' ? 'div' : 'span'))
  .replaceAll(
    '/static/mark.png',
    'data:image/png;base64,' + readFileSync('src/static/mark.png').toString('base64')
  )
  .replaceAll(
    '/static/beacon.jpg',
    'data:image/jpeg;base64,' + readFileSync('src/static/beacon.jpg').toString('base64')
  )
  .replaceAll('@tap=', '@click=')
const { descriptor, errors } = parse(attr, { filename: 'Pocket.vue' })
assert.deepEqual(errors, [])
const compiled = compileScript(descriptor, { id: 'pocket', inlineTemplate: true, genDefaultAs: 'Pocket' })
const web = await build({
  stdin: {
    contents: compiled.content + `\nimport {createApp} from 'vue'\ncreateApp(Pocket).mount('#app')`,
    resolveDir: src,
    sourcefile: 'Pocket.vue',
  },
  platform: 'browser',
  format: 'iife',
  globalName: 'PocketComponent',
  target: 'es2020',
  bundle: true,
  write: false,
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_OPTIONS_API__: 'true',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },
  plugins: [
    {
      name: 'offline-ui',
      setup(b) {
        b.onResolve({ filter: /^\.\/(bridge|records)\.js$/ }, (args) => ({
          path: args.path,
          namespace: 'offline',
        }))
        b.onLoad({ filter: /.*/, namespace: 'offline' }, (a) => ({
          contents: a.path.includes('records') ? data : plain(join(src, 'web.mjs')),
          resolveDir: src,
          loader: 'js',
        }))
      },
    },
  ],
})

const script = (s) => '<script>' + s.replace(/<\/script/gi, '<\\/script') + '\n</script>'
const credits = [
  'vue',
  '@vue/runtime-core',
  '@vue/runtime-dom',
  '@vue/shared',
  '@vue/reactivity',
  '@noble/curves',
  '@noble/hashes',
]
  .map((name) => name + '\n' + plain('node_modules/' + name + '/LICENSE'))
  .join('\n\n')
const html =
  '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; object-src \'none\'; base-uri \'none\'"><title>签序 · 离线验签</title><style>' +
  descriptor.styles[0].content +
  '</style></head><body><div id="app">正在本机启动离线验签。若无法加载，请使用支持大整数的新版浏览器。</div>' +
  script(await compileVerifier()) +
  script(web.outputFiles[0].text) +
  '<template id="open-source-notices"><pre>' +
  credits.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
  '</pre></template></body></html>'
const page = 'dist/签序-断网查签.html'
text(page, html)
console.log('Browser', Buffer.byteLength(html))

if (!process.argv.includes('--web-only')) {
  const test = process.argv.includes('--local-id')
  const read = (p) => JSON.parse(plain(p))
  const destination = resolve(test ? '.local/pocket-wx' : 'dist/pocket/mp-weixin')
  const work = resolve('.local')
  mkdirSync(work, { recursive: true })
  const temp = mkdtempSync(join(work, 'pocket-compile-'))
  try {
    const config = read('src/manifest.json')
    config.name = '签序 · 离线验签'
    // es6 transpilation rewrites bigint exponentiation in the pinned BLS library.
    // Keep ES2020 and require native BigInt. Never approximate the values.
    Object.assign(config['mp-weixin'].setting, { urlCheck: true, es6: false, minified: false })
    if (test) {
      const id = read('dist/build/mp-weixin/project.config.json').appid
      assert(/^wx[a-f0-9]{16}$/.test(id), '请先在本地构建测试号')
      config['mp-weixin'].appid = id
    }
    const pages = {
      pages: [
        {
          path: 'pages/pocket/index',
          style: { navigationBarTitleText: '签序 · 离线验签', navigationStyle: 'custom' },
        },
      ],
      globalStyle: read('src/pages.json').globalStyle,
    }
    const save = (file, value) => text(join(temp, file), value)
    for (const name of ['package.json', 'vite.config.js', 'index.html', 'tsconfig.json'])
      save(name, plain(name))
    save('src/manifest.json', JSON.stringify(config))
    save('src/pages.json', JSON.stringify(pages))
    save('src/App.vue', '<script>export default {}</script><style>page{background-color:#f6f5ef}</style>')
    save(
      'src/main.ts',
      "import {createSSRApp} from 'vue';import App from './App.vue';export function createApp(){return{app:createSSRApp(App)}}"
    )
    save('src/pages/pocket/index.vue', source)
    save('src/pages/pocket/records.js', data)
    save('src/pages/pocket/bridge.js', plain(join(src, 'wechat.mjs')))
    for (const art of ['mark.png', 'beacon.jpg']) save('src/static/' + art, readFileSync('src/static/' + art))
    const env = { ...process.env }
    for (const key of Object.keys(env)) if (/^(UNI_|QX_|VITE_)/.test(key)) delete env[key]
    const run = spawnSync(
      process.execPath,
      [join(root, 'node_modules/@dcloudio/vite-plugin-uni/bin/uni.js'), 'build', '-p', 'mp-weixin'],
      { cwd: temp, env, encoding: 'utf8', windowsHide: true }
    )
    if (run.status !== 0)
      throw Error(test ? '本机测试编译失败' : run.stderr?.slice(-1700) || run.stdout?.slice(-1200))
    const srcDir = join(temp, 'dist/build/mp-weixin')
    const check = read(join(srcDir, 'project.config.json'))
    assert.equal(check.setting.urlCheck, true)
    assert.equal(check.setting.es6, false)
    assert.equal(check.setting.minified, false)
    if (!test) assert(!/^wx/.test(check.appid), '请勿在公开包中放入真实 AppID')
    const requireFiles = readdirSync(srcDir, { recursive: true }).filter(
      (f) => f.endsWith('.js') && plain(join(srcDir, f)).includes('pocket-core')
    )
    assert(requireFiles.every((f) => plain(join(srcDir, f)).includes('../../common/pocket-core.js')))
    assert(
      requireFiles.length === 1 && dirname(join(srcDir, requireFiles[0])) === join(srcDir, 'pages/pocket'),
      '离线验签入口不在预期位置'
    )
    text(join(srcDir, 'common/pocket-core.js'), await compileVerifier('mp'))
    const files = readdirSync(srcDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    let total = 0
    for (const f of files) {
      const file = join(f.parentPath, f.name)
      const body = readFileSync(file)
      if (f.name.endsWith('.js')) {
        assert(
          !/X-QX-Pair|127\.0\.0\.1:4318|qx-campus|loginByWeixin|BEGIN PRIVATE|qx-commands/i.test(
            body.toString()
          ),
          '打包范围异常'
        )
      }
      total += body.length
      text(join(destination, relative(srcDir, file)), body)
    }
    assert(total < 2 * 1024 * 1024)
    console.log('WeChat', test ? 'local' : 'share', files.length, total)
  } finally {
    assert(dirname(temp) === work && temp.startsWith(join(work, 'pocket-compile-')))
    rmSync(temp, { recursive: true, force: true })
  }
}
