/**
 * Read-only H5 scanner acceptance. Run node scripts/remote/check-scan.mjs [site-root]
 * against a local preview or the deployed site. No device camera is accessed.
 * The decoder, file input, video element and route handling are the actual app's.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js'
import level from 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js'
import png from 'pngjs'

const root = new URL(process.argv[2] || 'http://127.0.0.1:4332/')
assert(
  root.protocol === 'https:' ||
    (root.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(root.hostname))
)
assert(
  !root.username && !root.password && !root.hash && !root.search,
  'Use a site root without query or hash'
)
if (!root.pathname.endsWith('/')) root.pathname += '/'
const room = JSON.parse(readFileSync(new URL('../../docs/web/35063494/roster.json', import.meta.url)))
assert.equal(room.id, 'DF9690558067B8A11')
const fragment = '#/pages/event/index?id=' + room.id
const invite = root.href + fragment
const out = join(
  fileURLToPath(new URL('../../.local/', import.meta.url)),
  'scan-' + new Date().toISOString().replace(/[:.]/g, '-')
)
mkdirSync(out, { recursive: true })

function makeQR(filename, data) {
  const qr = new QRCode(0, level.M)
  qr.addData(data)
  qr.make()
  const side = qr.getModuleCount()
  const scale = Math.floor(480 / (side + 8))
  const size = (side + 8) * scale
  const image = new png.PNG({ width: size, height: size })
  image.data.fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (!qr.isDark(y, x)) continue
      for (let row = (y + 4) * scale; row < (y + 5) * scale; row++) {
        const position = (row * size + (x + 4) * scale) * 4
        for (let i = 0; i < scale; i++) image.data.writeUInt32BE(0x092e2cff, position + i * 4)
      }
    }
  }
  const path = join(out, filename + '.png')
  writeFileSync(path, png.PNG.sync.write(image))
  return path
}
const linkPNG = makeQR('invitation', invite)
const codePNG = makeQR('event-number', room.id)
const foreignPNG = makeQR('other-origin', 'https://example.invalid/' + fragment)
const executablePath = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p))
assert(executablePath, 'Set BROWSER to the path of Edge or Chromium')
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--use-fake-device-for-media-stream'],
})
const errors = []
const unexpected = []
let step = 'home'
let page
let details = 0
let readsAtOpen = 0

// Supply real canvas video frames to the scanner. Never replace its QR reader
// or generate a synthetic "recognized" event. A live track stays live until
// the application itself calls stop().
function installVideoSource() {
  const state = { tracks: [], attempts: 0, denied: false, image: null }
  window.__scanTest = state
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} })
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    value: async (options) => {
      state.attempts++
      if (state.denied || !options?.video) throw new DOMException('Camera off', 'NotAllowedError')
      const frame = document.createElement('canvas')
      frame.width = frame.height = 640
      const context = frame.getContext('2d')
      const stream = frame.captureStream(12)
      const [track] = stream.getVideoTracks()
      state.tracks.push(track)
      function draw() {
        context.fillStyle = '#f6f5f0'
        context.fillRect(0, 0, 640, 640)
        const qr = state.image
        if (qr) context.drawImage(qr, (640 - qr.width) / 2, (640 - qr.height) / 2)
      }
      draw()
      const timer = setInterval(() => (track.readyState === 'ended' ? clearInterval(timer) : draw()), 75)
      return stream
    },
  })
}
const panel = () => page.locator('.qx-scanner').last()
const screenshot = (name) => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
async function home(width) {
  readsAtOpen = details
  if (page) await page.context().close()
  page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width, height: 844 },
    isMobile: width < 600,
    hasTouch: width < 600,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('popup', () => unexpected.push('popup'))
  await page.addInitScript(installVideoSource)
  await page.route('**/*', (route) => {
    const request = route.request()
    const destination = new URL(request.url())
    if (request.isNavigationRequest() && destination.origin !== root.origin) {
      unexpected.push('off-site navigation')
      return route.abort()
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue()
    if (request.method() === 'POST' && destination.pathname.endsWith('/api/draw')) {
      const body = request.postDataJSON()
      if (body.name === 'qx-daily' && ['mine', 'account', 'getRoom'].includes(body.method)) {
        if (body.method === 'getRoom') {
          if (body.args?.[0] !== room.id) {
            unexpected.push('wrong room')
            return route.abort()
          }
          details++
        }
        return route.continue()
      }
    }
    unexpected.push('non-read request')
    return route.abort()
  })
  await page.goto(root.href, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.getByText('扫一扫', { exact: true }).first().waitFor()
  await page.waitForTimeout(300)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  await screenshot('home-' + width)
}
async function scan(deny = false) {
  await page.evaluate((deny) => {
    window.__scanTest.denied = deny
    window.__scanTest.image = null
  }, deny)
  await page.getByText('扫一扫', { exact: true }).first().click()
  await panel().waitFor()
  await panel().locator('input[type=file]').waitFor({ state: 'attached' })
  await panel().getByText('从相册选择', { exact: true }).first().waitFor()
  if (deny) {
    await page.waitForFunction(() => window.__scanTest.attempts > 0)
    await panel().getByText('重新开启相机', { exact: true }).waitFor()
  } else await cameraReady()
  const width = page.viewportSize().width
  assert(await panel().evaluate((el) => el.scrollWidth <= el.clientWidth + 2))
  await screenshot('scanner-' + width)
}
async function cameraReady() {
  await page.waitForFunction(
    () =>
      window.__scanTest.tracks.some((t) => t.readyState === 'live') &&
      document.querySelector('.qx-scanner video')?.readyState >= 2
  )
}
async function stopped() {
  await panel().waitFor({ state: 'hidden' })
  await page.waitForFunction(() => window.__scanTest.tracks.every((t) => t.readyState === 'ended'))
}
async function arrived() {
  await page.waitForURL(invite)
  await stopped()
  await page.getByText('活动票根', { exact: true }).last().waitFor()
  for (let attempt = 0; attempt < 40 && details === readsAtOpen; attempt++) await page.waitForTimeout(50)
  assert(details > readsAtOpen, 'The activity page must request the expected room')
  if (root.protocol === 'https:') await page.getByText(room.id, { exact: true }).last().waitFor()
  assert.equal(page.url(), invite)
}
try {
  console.log('Screenshots and PNG inputs:', out)
  step = 'camera and release'
  await home(390)
  await scan()
  await screenshot('01-camera')
  await panel().locator('[aria-label="关闭扫码"]').click()
  await stopped()
  console.log('PASS 1/4 • opening and closing the scanner releases the camera track')

  step = 'camera recognizes bare activity number'
  await scan()
  await page.evaluate(
    async (pngData) => {
      const image = new Image()
      image.src = pngData
      await image.decode()
      window.__scanTest.image = image
    },
    'data:image/png;base64,' + readFileSync(codePNG).toString('base64')
  )
  await arrived()
  console.log('PASS 2/4 • actual video decoder reads a bare number and releases the track')

  step = 'album and origin validation'
  await home(1366)
  await scan(true)
  const file = panel().locator('input[type=file]')
  await file.setInputFiles(foreignPNG)
  await panel().getByText('未识别到签序活动', { exact: false }).first().waitFor()
  assert.equal(new URL(page.url()).origin, root.origin)
  assert(!page.url().includes(fragment))
  await screenshot('02-rejected')
  await file.setInputFiles(linkPNG)
  await arrived()
  if (root.protocol === 'https:') await screenshot('03-opened')
  console.log('PASS 3/4 • camera denied, foreign URL refused, valid PNG invitation accepted')

  step = 'manual fallback'
  await home(320)
  await scan(true)
  await page.evaluate(() => {
    window.__scanTest.denied = false
  })
  await panel().getByText('重新开启相机', { exact: true }).click()
  await cameraReady()
  await panel().getByText('输入活动编号', { exact: true }).first().click()
  await stopped()
  await page
    .locator('input[aria-label="完整活动编号"], [aria-label="完整活动编号"] input')
    .last()
    .fill(room.id)
  await page.getByText('打开活动', { exact: true }).last().click()
  await arrived()
  assert(details >= 3, 'Missing room reads after scan')
  assert.deepEqual(errors, [])
  assert.deepEqual(unexpected, [])
  console.log('PASS 4/4 • manual fallback releases camera, opens the same room, read-only requests')
} catch (error) {
  console.error('FAIL', step, error.message, { errors, unexpected, details })
  if (page) await screenshot('failure').catch(() => {})
  process.exitCode = 1
} finally {
  await browser.close()
}
