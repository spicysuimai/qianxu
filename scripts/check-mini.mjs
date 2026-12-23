import assert from 'node:assert/strict'
import { readFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { resolve, join, dirname, relative } from 'node:path'
import { spawnSync } from 'node:child_process'

const campus = process.argv.includes('--campus')
const pocket = process.argv.includes('--pocket')
const root = resolve(
  pocket ? 'dist/pocket/mp-weixin' : campus ? 'dist/campus/unbound/mp-weixin' : 'dist/build/mp-weixin'
)
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => './' + relative(root, join(f.parentPath, f.name)).replaceAll('\\', '/'))
const json = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
const config = json('project.config.json')
assert.equal(config.compileType, 'miniprogram')
const app = json('app.json')
if (campus) {
  assert.equal(config.setting.es6, false, '禁止对 BigInt 验签模块二次转译')
  assert.equal(config.setting.minified, false)
  assert.equal(config.setting.urlCheck, true)
  const share = readFileSync(join(root, 'pages/event/index.wxml'), 'utf8')
  assert(share.includes('open-type="share"'))
  const product = files
    .filter((x) => x.endsWith('.js') || x.endsWith('.wxml'))
    .map((f) => readFileSync(join(root, f), 'utf8'))
    .join('')
  assert(!/127\.0\.0\.1:4318|模拟报名|模拟信标|切换身份|native-isolated|fixtureCloud/.test(product))
  for (const key of ['QXS2.', 'qx-campus', 'qx-daily', 'loginByWeixin', 'getProof', 'open-type="share"'])
    assert(product.includes(key), key)
}
assert.deepEqual(
  app.pages,
  pocket
    ? ['pages/pocket/index']
    : ['home', 'event', 'create', 'verify', 'lab', 'quick'].map((k) => 'pages/' + k + '/index')
)
const filesOf = (ext) => files.filter((f) => f.endsWith('.' + ext)).sort()
const components = new Set()
if (files.includes('./components/Sheet.wxml')) {
  const sheet = readFileSync(join(root, 'components/Sheet.wxml'), 'utf8')
  assert.match(
    sheet,
    /<view\b[^>]*\bclass="sheet"[^>]*\bcatchtap=/,
    '弹层内部点击必须阻止冒泡，避免定位或切换时误关'
  )
}
for (const path of filesOf('wxml')) {
  const src = path.slice(0, -5)
  const info = json(src + '.json')
  assert.ok(files.includes(src + '.js'), src + ' 缺少脚本')
  for (const [name, from] of Object.entries(info.usingComponents || {})) {
    assert.notEqual(name, 'icon', '自定义图标与原生组件重名')
    const base = from.startsWith('/') ? resolve(root, from.slice(1)) : resolve(root, dirname(src), from)
    assert.ok(existsSync(base + '.wxml'), from + ' 缺少模板')
    components.add(base)
  }
}
for (const path of app.pages) assert.ok(files.includes('./' + path + '.wxml'), path)
const bytes = files.reduce((n, f) => n + statSync(join(root, f)).size, 0)
assert.ok(bytes < 2 * 1024 * 1024, '主包超过 2 MiB 目标')
console.log(app.pages.length + ' 页、' + components.size + ' 组件，未压缩共 ' + bytes + ' 字节')
const compiler =
  process.env.WX_COMPILER_DIR || 'D:/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec'
const out = resolve(pocket ? '.local/compiled-pocket' : campus ? '.local/compiled-campus' : '.local/compiled')
mkdirSync(out, { recursive: true })
for (const [cmd, ext, output] of [
  ['wcc', 'wxml', 'pages.js'],
  ['wcsc', 'wxss', 'styles.js'],
]) {
  const bin = join(compiler, cmd + (process.platform === 'win32' ? '.exe' : ''))
  if (!existsSync(bin)) {
    if (process.env.WX_COMPILER_DIR) throw new Error('未找到指定编译器 ' + cmd)
    console.log('未找到 ' + cmd + '，跳过微信原生编译检查')
    continue
  }
  const source = filesOf(ext)
  assert.ok(source.length > 0)
  const r = spawnSync(bin, ['-o', join(out, output), ...source], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (r.error) throw r.error
  assert.equal(r.status, 0, String(r.stderr || r.stdout || cmd).slice(-2000))
  console.log(cmd + ' 通过 · ' + source.length + ' 个 ' + ext + ' 文件')
}
