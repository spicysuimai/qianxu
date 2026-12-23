// Qianxu original print plates. Authoring only. No remote images or fonts.
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs'
mkdirSync('src/static', { recursive: true })
const paths = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
const browser = await chromium.launch({ executablePath: paths.find((v) => v && existsSync(v)) })
function fern(x, y, a, s, count, opa) {
  let d =
    '<g opacity="' +
    opa +
    '" transform="translate(' +
    x +
    ' ' +
    y +
    ') rotate(' +
    a +
    ') scale(' +
    s +
    ')" fill="#d8eded">'
  d += '<path d="M-2 24Q6 -76 56 -185Q10 -76 1.4 24Z"/>'
  for (let i = 0; i < count; i++) {
    let t = i / count,
      u = t * 0.92 + 0.03,
      py = -184 * u,
      px = 56 * u * u + 1.6 * Math.sin(4 * u),
      w = 49 * Math.pow(1 - u, 0.53) * (1 + 0.06 * Math.cos(i * 4))
    for (const side of [-1, 1]) {
      let size = w * (side == 1 ? 1.1 : 0.9),
        alpha = 0.76 + 0.22 * Math.abs(Math.sin(i * 3.67 + side))
      d +=
        '<g transform="translate(' +
        px +
        ' ' +
        (py + side * 1.5) +
        ') rotate(' +
        (14 + u * 23) +
        ') scale(' +
        (side * size) / 48 +
        ' ' +
        size / 48 +
        ')"><path fill-opacity="' +
        alpha +
        '" d="M0 0Q3 -7 11 -9L10 -7L18 -12L18 -10Q22 -14 27 -14L26 -12L34 -17L34 -15Q43 -19 49 -18Q43 -13 35 -10L37 -10L28 -7L30 -6Q26 -4 19 -4L21 -3L10 -1L12 0Q7 2 0 0Z"/><path d="M1 0Q20 -5 45 -17M12 -3L15 -8M21 -7L24 -11M24 -8L30 -8M6 -2L8 -5" fill="none" stroke="#275e95" opacity=".62" stroke-width=".65"/></g>'
    }
  }
  return d + '</g>'
}
function blue(id, small = false) {
  let f =
    fern(173, 179, 21, 1.33, 24, 0.95) +
    fern(266, 185, 35, 1.11, 25, 0.62) +
    fern(106, 198, -3, 0.66, 21, 0.38) +
    fern(342, 99, -7, 0.69, 21, 0.9)
  return (
    '<svg viewBox="' +
    (small ? '157 0 146 146' : '0 0 324 151') +
    '" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><filter id="grain' +
    id +
    '"><feTurbulence type="fractalNoise" baseFrequency=".62" numOctaves="3" stitchTiles="stitch" seed="5"/><feColorMatrix type="saturate" values="0"/></filter><radialGradient id="ink' +
    id +
    '" cx=".74" cy=".53" r=".7"><stop stop-color="#2d73b0"/><stop offset=".62" stop-color="#124996"/><stop offset="1" stop-color="#0c3579"/></radialGradient></defs><path fill="url(#ink' +
    id +
    ')" d="M0 0h324v151H0z"/><g transform="rotate(-18 245 76)" fill="none" stroke="#b8dfef" opacity=".43" stroke-width=".5">' +
    Array.from(
      { length: 12 },
      (_, i) => '<ellipse cx="233" cy="76" rx="' + (62 + 2.8 * i) + '" ry="' + (60 + 5 * i) + '"/>'
    ).join('') +
    '</g>' +
    f +
    '<path d="M0 0h324v151H0z" filter="url(#grain' +
    id +
    ')" style="mix-blend-mode:soft-light" opacity=".82"/><path d="M9 8v8m-4-4h8m298 127h8m-4-4v8" stroke="#c2d7da" opacity=".8" stroke-width=".65"/></svg>'
  )
}

const wrap = (body) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 324 151" preserveAspectRatio="xMidYMid slice">' +
  body +
  '</svg>'
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
const rose = (x, y, r) =>
  '<g transform="translate(' +
  x +
  ' ' +
  y +
  ') scale(' +
  r +
  ')" fill="none" stroke="#ffdfbe" stroke-width=".48">' +
  many(48, (i) => '<ellipse cy="-32.5" rx="15.2" ry="41.5" transform="rotate(' + i * 7.5 + ')"/>') +
  '<circle r="9" fill="#ffe5bc"/><circle r="76.5"/><circle r="78.5"/></g>'
const print = wrap(
  '<defs><linearGradient id="r"><stop stop-color="#772b24"/><stop offset="1" stop-color="#c15331"/></linearGradient></defs><path fill="url(#r)" d="M0 0h324v151H0z"/>' +
    rose(233, 73, 0.91) +
    rose(165, 161, 0.46) +
    rose(314, 6, 0.38)
)
const ocean = wrap(
  '<defs><linearGradient x2="0" y2="1" id="o"><stop stop-color="#10363d"/><stop offset="1" stop-color="#096256"/></linearGradient></defs><path fill="url(#o)" d="M0 0h324v151H0z"/><circle cx="242" cy="44" r="23" fill="#ffe39a"/>' +
    many(
      55,
      (i) =>
        '<path fill="none" stroke="#c2ede1" opacity=".86" stroke-width=".85" d="M-4 ' +
        (95 + i * 1.8) +
        ' Q42 ' +
        (77 + i * 2.8) +
        ' 104 ' +
        (101 + i * 1.75) +
        ' T221 ' +
        (91 + i * 2) +
        ' T339 ' +
        (45 + i * 3.3) +
        '"/>'
    ) +
    many(
      24,
      (i) =>
        '<path d="M130 ' +
        (85 + i * 3.25) +
        'Q181 ' +
        (50 + i * 4.75) +
        ' 218 ' +
        (74 + i * 3.4) +
        'T339 ' +
        (27 + i * 3.65) +
        '" fill="none" stroke="#fce7b2" stroke-width=".5" opacity=".55"/>'
    )
)
const logo =
  '<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="12" fill="#075d56"/><g transform="rotate(-21 20 20)" stroke="white" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.1" fill="none"><path d="M7 11h26v6a3 3 0 0 0 0 6v6H7v-6a3 3 0 0 0 0-6Z"/><path d="M13 19l3.8 4 6-6M26 14v1m0 4v2m0 4v1"/></g></svg>'
const seal =
  '<svg viewBox="0 0 100 100"><g transform="translate(50 50)" stroke="#075d56" fill="none" stroke-width="1.25">' +
  many(40, (i) => '<ellipse cy="-38" rx="6" ry="9.5" transform="rotate(' + 9 * i + ')"/>') +
  '<circle r="34" fill="#ecf7eb" stroke-width="1.25"/><path d="M-15 0l10 10 20-23" stroke-linecap="round" stroke-linejoin="round" stroke-width="4.8"/></g></svg>'
const page = await browser.newPage()
for (const [name, art, width, height, x] of [
  ['fern', blue(1), 972, 453, 0],
  ['print', print, 972, 453, 0],
  ['sea', ocean, 972, 453, 0],
  ['fern-tile', blue(1), 192, 192, 218],
  ['print-tile', print, 192, 192, 233],
  ['sea-tile', ocean, 192, 192, 237],
  ['mark', logo, 160, 160, 0],
  ['stamp', seal, 300, 300, 0],
]) {
  const icon = name === 'mark' || name === 'stamp'
  await page.setViewportSize({ width, height })
  const plate = x ? art.replace('0 0 324 151', x - 75.5 + ' 0 151 151') : art
  await page.setContent(
    '<style>*{margin:0}svg{display:block;width:100vw;height:100vh}canvas{position:fixed;inset:0;mix-blend-mode:overlay;opacity:.17}</style>' +
      plate
  )
  if (!icon && !name.startsWith('fern'))
    await page.evaluate(() => {
      const cv = document.createElement('canvas')
      cv.width = innerWidth
      cv.height = innerHeight
      const ctx = cv.getContext('2d'),
        img = ctx.createImageData(innerWidth, innerHeight)
      let seed = 313
      for (let i = 0; i < img.data.length; i += 4) {
        seed = (seed * 16807) % 2147483647
        img.data[i] = img.data[i + 1] = img.data[i + 2] = seed % 255
        img.data[i + 3] = 255
      }
      ctx.putImageData(img, 0, 0)
      document.body.append(cv)
    })
  const data = await page.screenshot(
    icon ? { type: 'png', omitBackground: true } : { type: 'jpeg', quality: 88 }
  )
  writeFileSync('src/static/' + name + (icon ? '.png' : '.jpg'), data)
  console.log(name, data.length)
}
await browser.close()
const icons = {}
for (const name of 'ticket ticket-check shield-check wallet plus arrow-right arrow-left arrow-up-right chevron-right chevron-left chevron-down chevron-up calendar-days clock-3 circle-check circle-alert circle-x users map-pin share-2 external-link scan-line search sliders-horizontal copy flask-conical list-ordered user-round user-round-check bell badge-check x minus check settings-2 settings refresh-cw lock-keyhole lock-keyhole-open eye eye-off key-round file-check-2 fingerprint download file-up sparkle wand-sparkles circle-help arrow-down-to-line send horizontal-ellipsis info tag circle-dot pencil-line sparkles rotate-ccw loader-circle hash image link-2 book-open landmark archive qr-code layers-3 chart-no-axes-column-increasing octagon-alert timer play step-forward chevrons-right monitor-smartphone menu calendar-clock check-check'.split(
  ' '
)) {
  const path = 'node_modules/lucide-static/icons/' + name + '.svg'
  if (!existsSync(path)) {
    console.log('missing', name)
    continue
  }
  icons[name] = readFileSync(path, 'utf8')
    .replace(/<!--[\s\S]*?-->/, '')
    .replace(/class="[^"]+"/, '')
    .replace(/\s+/g, ' ')
    .replace('stroke-width="2"', 'stroke-width="1.8"')
    .trim()
}
writeFileSync('src/icons.json', JSON.stringify(icons, null, 2))
copyFileSync('node_modules/lucide-static/LICENSE', 'src/static/LUCIDE-LICENSE.txt')
