/** Original engraved coastal beacon for the evidence screen. No outside assets. */
import { chromium } from 'playwright-core'
import { existsSync, writeFileSync } from 'node:fs'
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((v) => v && existsSync(v)),
})
try {
  const page = await browser.newPage()
  const art = await page.evaluate(() => {
    const w = 1260,
      h = 650,
      canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const c = canvas.getContext('2d')
    let seed = 6917
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const ink = '#0b2938',
      gold = '#f6d69d',
      mint = '#d7eada'
    function shape(path, fill, stroke, line = 1) {
      const p = new Path2D(path)
      if (fill) {
        c.fillStyle = fill
        c.fill(p)
      }
      if (stroke) {
        c.strokeStyle = stroke
        c.lineWidth = line
        c.stroke(p)
      }
    }
    function line(x, y, u, v, color, width) {
      shape('M' + x + ' ' + y + 'L' + u + ' ' + v, null, color, width)
    }
    function gradient(x, y, u, v, a, b) {
      const g = c.createLinearGradient(x, y, u, v)
      g.addColorStop(0, a)
      g.addColorStop(1, b)
      return g
    }
    c.fillStyle = gradient(230, 140, 1190, 450, '#0b333c', '#216467')
    c.fillRect(0, 0, w, h)
    const glow = c.createRadialGradient(960, 202, 12, 960, 202, 470)
    glow.addColorStop(0, '#ddb27999')
    glow.addColorStop(0.53, '#64a49b3d')
    glow.addColorStop(1, '#23727500')
    c.fillStyle = glow
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 570; i++) {
      const x = rand() * w,
        y = rand() * 420,
        sz = rand() ** 7 * 2 + 0.45
      c.fillStyle = rand() > 0.8 ? gold : '#caeee6a8'
      c.beginPath()
      c.arc(x, y, sz, 0, 2 * Math.PI)
      c.fill()
      if (sz >= 2.25) {
        line(x - 7, y, x + 7, y, mint, 1.5)
        line(x, y - 7, x, y + 7, mint, 1.5)
      }
    }
    c.save()
    c.translate(965, 183)
    for (const r of [28, 35, 64, 102, 155, 162, 221, 229, 295, 315, 319, 411, 469, 585, 592]) {
      c.beginPath()
      c.arc(0, 0, r, 0, Math.PI * 2)
      c.strokeStyle = r > 230 ? '#b7e0d358' : '#fff2bb88'
      c.lineWidth = 1.35
      c.stroke()
    }
    for (let i = 0; i < 180; i++) {
      c.rotate(Math.PI / 90)
      line(0, 228, 0, i % 5 ? 234 : 244, '#e4dfb399', 1.3)
      if (!(i % 15)) line(0, 249, 0, 315, '#e4dfb37a', 1)
    }
    c.restore()
    for (let i = 0; i < 16; i++) {
      line(360 + i * 35, 366 + 4 * Math.sin(i), 918 - i * 13, 366 + 4 * Math.sin(i), '#dbf1c836', 1)
    }
    shape('M963 183L190 18L120 318Z', gradient(250, 100, 960, 192, '#fff9b800', '#fbda9190'))
    shape('M963 183L1260 77L1260 195Z', gradient(960, 190, 1260, 193, '#fff1bbd9', '#ffdf9a18'))
    c.fillStyle = gradient(0, 419, 0, h, '#1b5559', '#0a343e')
    c.fillRect(0, 419, w, h - 419)
    for (let i = 0; i < 45; i++) {
      const y = 420 + i * 5.2
      c.beginPath()
      for (let x = -20; x <= 1280; x += 4) {
        const q =
          y +
          Math.sin(x * 0.018 + i * 0.16) * (i * 0.34 + 2) +
          Math.cos(0.053 * x + 0.4 * i) * (i * 0.08) +
          rand() * 0.5
        if (x === -20) c.moveTo(x, q)
        else c.lineTo(x, q)
      }
      c.strokeStyle = i % 4 === 0 ? '#e3ebc4ad' : '#9dded870'
      c.lineWidth = 1 + i * 0.016
      c.stroke()
    }
    for (let i = 0; i < 105; i++) {
      const x = 810 + rand() * 270,
        y = 419 + rand() * 220
      line(x, y, x + rand() * 63, y - 1, gold, rand() * 1.6)
    }
    shape(
      'M727 497L769 472L804 458L826 460L842 433L866 424L876 406L927 411L944 385L1005 392L1043 416L1092 420L1135 449L1197 486L1260 498L1260 532L785 508Z',
      ink,
      '#bce9d5',
      2
    )
    for (let i = 0; i < 70; i++) {
      const x = 855 + rand() * 193,
        y = 436 + rand() * 54
      line(x, y, x + rand() * 40, y - 5, '#64988f90', 1.35)
    }
    for (let i = 0; i < 8; i++) line(900, 415 - i * 3, 1030, 415 - i * 3, i % 2 ? mint : '#326968', 2)
    shape('M914 391L938 224H993L1016 391Z', mint, ink, 4)
    shape('M976 226L992 225L1015 390H983Z', '#688c81')
    for (let i = 0; i < 40; i++) {
      const y = 230 + i * 4
      line(938 - (y - 224) * 0.14, y, 992 + (y - 224) * 0.14, y, '#55797888', 1)
    }
    shape('M921 338L927 303L1000 270L1005 304Z', '#bd6c45', ink, 2)
    shape('M949 390V360A11 11 0 0 1 971 360V390Z', ink)
    for (let i = 0; i < 2; i++) {
      c.fillStyle = ink
      c.fillRect(951, 247 + 39 * i, 11, 19)
    }
    shape('M919 212H1010L992 230H938Z', ink, mint, 3)
    shape('M937 204V166H991V204Z', gold, ink, 5)
    for (const x of [938, 950, 978, 992]) line(x, 163, x, 203, ink, 3)
    shape('M925 164Q962 112 1003 164Z', ink, mint, 3)
    line(965, 109, 965, 147, gold, 3)
    c.beginPath()
    c.arc(965, 109, 5, 0, Math.PI * 2)
    c.fillStyle = gold
    c.fill()
    for (const x of [920, 930, 940, 951, 965, 977, 989, 1000, 1010]) line(x, 195, x, 210, ink, 2)
    line(919, 195, 1010, 195, ink, 3)
    c.beginPath()
    c.arc(964, 182, 12, 0, Math.PI * 2)
    c.fillStyle = '#fffde3'
    c.fill()
    for (const [x, y] of [
      [740, 264],
      [683, 229],
      [713, 200],
      [1163, 319],
      [1142, 293],
    ]) {
      shape('M' + x + ' ' + y + 'q11 -3 21 6q4 -11 19 -14', null, '#e8edcf', 2.5)
    }
    shape('M621 433L703 430L690 445H640Z', ink, mint, 2)
    line(667, 432, 667, 355, mint, 2)
    shape('M662 365L662 425L627 425Z', mint)
    shape('M672 380L691 423L672 423Z', gold)
    c.fillStyle = gradient(160, 0, 890, 0, '#072d3bf2', '#062b3400')
    c.fillRect(0, 0, w, h)
    const data = c.getImageData(0, 0, w, h)
    for (let i = 0; i < data.data.length; i += 4) {
      const d = (rand() + rand() - 1) * 15
      for (let k = 0; k < 3; k++) data.data[i + k] += d
    }
    c.putImageData(data, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
  })
  writeFileSync('src/static/beacon.jpg', Buffer.from(art, 'base64'))
} finally {
  await browser.close()
}
