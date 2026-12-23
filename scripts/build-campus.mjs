/** Build a campus-only target without writing into the local classroom build.
 * Direct API paths and simulation credentials must never appear in it. */
import {
  mkdirSync,
  mkdtempSync,
  cpSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  readdirSync,
} from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import {
  readSpace,
  validDcloud,
  validWx,
  validApplication,
  bindingMarker,
  cloudReady,
} from './product-config.mjs'
import { mobileVerifier } from './build-daily-mobile.mjs'
const root = resolve('.')
assert(Object.values(cloudReady(root)).every(Boolean), '请检查两组云对象的数据库权限、索引和定时任务')
const tempRoot = join(root, '.local')
mkdirSync(tempRoot, { recursive: true })
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const fixture = process.argv.includes('--fixture')
const bindingTest = process.argv.includes('--binding-test')
const fileUI = process.argv.includes('--file-ui')
const web = process.argv.includes('--web-cloud')
if(web) assert(!fileUI && !fixture && !bindingTest && !process.argv.includes('--linked'))
if (fileUI) assert(fixture && !bindingTest && !process.argv.includes('--linked'))
const out = web ? join(tempRoot,'web-cloud') : bindingTest
  ? join(tempRoot, 'binding-test')
  : fixture
    ? join(tempRoot, fileUI ? 'file-app' : 'campus-tests')
    : join(root, 'dist', 'campus')
const production = bindingTest || process.argv.includes('--linked')
const env = { ...process.env, VITE_QX_CLOUD: '1' }
if (bindingTest) {
  assert(!fixture && !process.argv.includes('--linked'))
  env.QX_DCLOUD_APPID = '__UNI__TESTONLY'
  env.QX_CAMPUS_APPID = 'wx' + '0'.repeat(16)
  delete env.QX_TEST_APPID
  delete env.UNI_CLOUD_PROVIDER
  env.UNI_CLOUD_SPACES = JSON.stringify([
    {
      id: 'qx-check-only',
      name: 'test-only',
      provider: 'aliyun',
      clientSecret: 'test-value',
      apiEndpoint: 'https://example.invalid',
      extra: 'server-secret-marker',
    },
  ])
}
const dcloudAppid = env.QX_DCLOUD_APPID
const appid = env.QX_CAMPUS_APPID
if (production) {
  assert(!fixture)
  assert(validWx(env), '请提供正式小程序 AppID，禁止复用演示配置')
  assert(validDcloud(env), '请提供与登录服务匹配的 DCloud AppID')
  assert(bindingTest || validApplication(env, root), '禁止使用本机演示配置')
  env.UNI_CLOUD_PROVIDER = JSON.stringify([readSpace(env)])
  delete env.UNI_CLOUD_SPACES
} else {
  delete env.UNI_CLOUD_PROVIDER
  delete env.UNI_CLOUD_SPACES
}
for (const name of [
  'QX_TEST_APPID',
  'VITE_DEMO_PAIR',
  'VITE_DEMO_ORIGIN',
  'UNI_INPUT_DIR',
  'UNI_OUTPUT_DIR',
  'UNI_CLI_CONTEXT',
])
  delete env[name]
const dir = mkdtempSync(join(tempRoot, 'campus-'))
try {
  for (const file of ['src', 'index.html', 'vite.config.js', 'tsconfig.json', 'package.json']) {
    cpSync(join(root, file), join(dir, file), {
      recursive: true,
      filter: (f) => !/[/\\]uni_modules([/\\]|$)/.test(f),
    })
  }
  const save = (path, value) => writeFileSync(join(dir, path), JSON.stringify(value, null, 2))
  if (fixture || web) {
    // Only a temporary H5 wrapper is compiled against a local test provider.
    const name = join(dir, 'src/services/campus.ts')
    writeFileSync(name, readFileSync(name, 'utf8').replace(/\buniCloud\b/g, web ? 'webCloud' : 'fixtureCloud'))
  }
  // Drop offline rehearsal controls from the template, including unreachable action sheets.
  for (const [name, count] of [
    ['components/Bar.vue', 2],
    ['pages/quick/index.vue', 3],
  ]) {
    const f = join(dir, 'src', name),
      raw = readFileSync(f, 'utf8')
    const ranges = /<!-- CLASSROOM_ONLY -->[\s\S]*?<!-- END_CLASSROOM -->/g
    assert.equal(raw.match(ranges)?.length, count, '请检查演示控件边界')
    const clean = raw
      .replace(ranges, '')
      .replaceAll("badge || (campusEnabled ? '签序' : '演示场次')", "badge || '签序'")
      .replaceAll('演示场次', '签序')
    assert(!clean.includes('END_CLASSROOM'))
    writeFileSync(f, clean)
  }
  const pages = read('src/pages.json')
  const paths = ['home', 'event', 'create', 'verify', 'lab', 'quick'].map((p) => 'pages/' + p + '/index')
  assert.deepEqual(
    pages.pages.map((p) => p.path),
    paths
  )
  for (const name of ['home', 'event', 'create', 'verify']) {
    copyFileSync(join(dir, 'src/campus', name, 'index.vue'), join(dir, 'src/pages', name, 'index.vue'))
  }
  writeFileSync(join(dir, 'src/services/mobile-reader.js'), await mobileVerifier())
  if (fileUI) (await import('./file-pages.mjs')).prepareRehearsal(dir)
  if (web) (await import('./remote/pages.mjs')).prepareWeb(dir)
  const app = join(dir, 'src/App.vue')
  writeFileSync(app, readFileSync(app, 'utf8').replace('</style>', "@import './styles/real.css';\n</style>"))
  save('src/pages.json', pages)
  const manifest = read('src/manifest.json')
  manifest.versionName = '0.3.0'
  manifest.versionCode = '30'
  if (production && dcloudAppid) manifest.appid = dcloudAppid
  manifest.description = '日常抽签与独立见证'
  // The IDE ES6 transformer converts bigint exponentiation into Number-only Math.pow.
  Object.assign(manifest['mp-weixin'].setting, { urlCheck: true, es6: false, minified: false })
  manifest['mp-weixin'].appid = production ? appid : ''
  save('src/manifest.json', manifest)
  for (const platform of fixture || web ? ['h5'] : ['mp-weixin', 'h5']) {
    const result = spawnSync(
      process.execPath,
      [join(root, 'node_modules/@dcloudio/vite-plugin-uni/bin/uni.js'), 'build', '-p', platform],
      {
        cwd: dir,
        env,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
      }
    )
    if (result.status !== 0) {
      if (!production) console.error(result.stderr?.slice(-2400) || result.stdout?.slice(-2000))
      throw Error('校园版构建失败 ' + platform)
    }
    const build = join(dir, 'dist/build', platform)
    if (platform === 'h5') {
      // uni H5 preloads a remote page shadow even on the offline landing page.
      for (const f of readdirSync(build, { recursive: true }).filter((f) => f.endsWith('.css'))) {
        const path = join(build, f)
        const raw = readFileSync(path, 'utf8')
        const local = raw.replaceAll(
          'url(https://cdn.dcloud.net.cn/img/shadow-grey.png)',
          'linear-gradient(to right,transparent,#10282415)'
        )
        if (raw !== local) writeFileSync(path, local)
      }
    }
    const files = readdirSync(build, { recursive: true }).filter((name) => name.endsWith('.js'))
    const content = files.map((name) => readFileSync(join(build, name), 'utf8')).join('')
    assert(
      content.includes('qx-daily') && content.includes('getProof') && content.includes('QXS2.'),
      '缺日常云对象或登记凭条'
    )
    assert(content.includes('qx-campus') && content.includes('getCommand'), '缺校园云对象调用')
    if (platform === 'mp-weixin') {
      assert.deepEqual(read(join(build, 'app.json')).pages, paths)
      assert(read(join(build, 'project.config.json')).setting.urlCheck)
      assert.equal(read(join(build, 'project.config.json')).setting.es6, false)
      assert.equal(read(join(build, 'project.config.json')).setting.minified, false)
      assert(content.includes('loginByWeixin'))
      if (production) {
        assert(read(join(build, 'project.config.json')).appid === appid, '未正确写入微信应用标识')
        assert(content.includes(dcloudAppid), '未正确写入 DCloud 应用标识')
        assert(content.includes('importObject') && content.includes('callFunction'), '微信端缺少云服务 SDK')
        assert(!content.includes('server-secret-marker'))
      }
    }
    assert(!content.includes('127.0.0.1:4318') && !content.includes('X-QX-Pair'), '发现本机调试入口')
    const templates =
      platform === 'mp-weixin'
        ? readdirSync(build, { recursive: true })
            .filter((n) => n.endsWith('.wxml'))
            .map((n) => readFileSync(join(build, n), 'utf8'))
            .join('')
        : ''
    assert(
      !/切换身份|演示场次|开始实网联调|模拟报名|手动快进|模拟信标/.test(templates + content),
      '校园产物含演示操作'
    )
    assert.equal(content.includes('fixtureCloud'), fixture)
    assert.equal(content.includes('webCloud'), web)
    const dest = join(out, production ? 'linked' : 'unbound', platform)
    mkdirSync(dest, { recursive: true })
    const marker = join(dest, '.qx-generated')
    // delete only files listed in our existing output manifest
    if (existsSync(marker))
      for (const item of read(marker)) {
        const previous = resolve(dest, item)
        assert(previous.startsWith(dest + (/win32/.test(process.platform) ? '\\' : '/')))
        if (existsSync(previous)) rmSync(previous)
      }
    const entries = readdirSync(build, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    for (const file of entries) {
      const src = join(file.parentPath, file.name)
      const to = join(dest, src.slice(build.length + 1))
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(src, to)
    }
    writeFileSync(
      marker,
      JSON.stringify(entries.map((e) => join(e.parentPath, e.name).slice(build.length + 1)))
    )
    console.log(
      platform,
      bindingTest ? '隔离构建检查，未连接任何服务' : production ? '已绑定构建' : '未绑定构建',
      files.length,
      '份脚本，日常抽签与独立见证共 6 页。'
    )
  }
  if (production) writeFileSync(join(out, 'linked', '.qx-binding.sha256'), bindingMarker(env) + '\n')
} finally {
  assert(dir.startsWith(join(tempRoot, 'campus-')) && dir !== tempRoot)
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
