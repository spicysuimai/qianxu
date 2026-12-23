import jsQR from 'jsqr'
const invitePattern = /^D[A-F0-9]{16}$/i
let current = null
// Only extract the public activity number. A QR code can never supply a navigation target.
export function inviteId(raw) {
  const text = String(raw || '').trim()
  if (invitePattern.test(text)) return text.toUpperCase()
  if (text.length > 450) return ''
  try {
    const url = new URL(text)
    const root = new URL('./', location.href).href
    const allowed = [
      root,
      'https://spicysuimai.github.io/qianxu/',
      'https://qianxu-draw.satinyfjord.chatgpt.site/',
    ]
    const id = url.hash.match(/^#\/pages\/event\/index\?id=(D[A-F0-9]{16})$/i)?.[1]
    url.hash = ''
    return id && allowed.includes(url.href) ? id.toUpperCase() : ''
  } catch {
    return ''
  }
}
function end(stream) {
  stream?.getTracks().forEach((track) => track.stop())
}

export function scanInvite(open, manual) {
  if (current) return
  const root = document.createElement('div')
  current = root
  root.className = 'qx-scanner'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', '扫描活动二维码')
  root.innerHTML = `<div class="qx-lens">
 <header><span>扫一扫</span><button class="sq-close" aria-label="关闭扫码">×</button></header>
 <div class="sq-frame"><video autoplay muted playsinline webkit-playsinline></video>
 <div class="sq-idle"><svg viewBox="0 0 48 48" width="56" height="56" aria-hidden="true" stroke="currentColor" stroke-width="2.4" fill="none"><rect x="5" y="5" width="14" height="14" rx="2"/><rect x="29" y="5" width="14" height="14" rx="2"/><rect x="5" y="29" width="14" height="14" rx="2"/><path d="M29 29h5v5h9m-14 9h9m5-14v-2M12 10v4m24-4v4M12 34v4"/></svg></div>
 <div class="sq-corners"></div><i></i></div>
 <strong role="status">请允许使用相机，或选择二维码图片</strong>
 <p>对准签序活动二维码。识别后仅打开活动，报名需本人确认。</p>
 <button class="sq-again" hidden>重新开启相机</button>
 <label class="sq-photo">从相册选择<input type="file" accept="image/*" aria-label="从相册选择"></label>
 <button class="sq-number">输入活动编号</button>
 <small>相机画面和图片只在本机识别，不上传</small></div>`
  const last = document.activeElement,
    oldOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  document.body.append(root)
  const el = (s) => root.querySelector(s),
    video = el('video'),
    status = el('strong'),
    retry = el('.sq-again'),
    file = el('input')
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d', { willReadFrequently: true })
  let stream = null,
    closed = false,
    timer,
    gen = 0,
    selecting = false
  const stop = () => {
    gen++
    clearTimeout(timer)
    end(stream)
    stream = null
    video.srcObject = null
    root.classList.remove('sq-running')
  }
  const escape = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
  }
  const visibility = () => {
    if (document.hidden && !selecting) {
      stop()
      status.textContent = '相机已暂停，可重新开启'
      retry.hidden = false
    }
  }
  function close() {
    if (closed) return
    closed = true
    stop()
    window.removeEventListener('keydown', escape)
    window.removeEventListener('pagehide', close)
    window.removeEventListener('hashchange', close)
    document.removeEventListener('visibilitychange', visibility)
    document.body.style.overflow = oldOverflow
    root.remove()
    current = null
    last?.focus?.({ preventScroll: true })
  }
  function accept(raw) {
    if (closed) return true
    const id = inviteId(raw)
    if (!id) return false
    close()
    open(id)
    return true
  }
  function read(source, width, height, max) {
    if (!ctx || width < 1 || height < 1) return ''
    const ratio = Math.min(1, max / Math.max(width, height))
    const w = Math.max(1, Math.round(width * ratio)),
      h = Math.max(1, Math.round(height * ratio))
    canvas.width = w
    canvas.height = h
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(source, 0, 0, w, h)
    const result = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
    return result?.data || ''
  }
  function frame(ticket) {
    if (closed || ticket !== gen) return
    if (video.readyState >= 2) {
      try {
        const code = read(video, video.videoWidth, video.videoHeight, 860)
        if (code && accept(code)) return
        if (code) status.textContent = '未识别到签序活动，请核对二维码'
      } catch {}
    }
    timer = setTimeout(() => frame(ticket), 190)
  }
  async function camera() {
    if (closed) return
    stop()
    retry.hidden = true
    const ticket = gen
    status.textContent = '正在打开相机…'
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error()
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      })
      if (ticket !== gen || closed) {
        end(media)
        return
      }
      stream = media
      video.muted = true
      video.srcObject = media
      await video.play()
      if (ticket !== gen || closed) return
      root.classList.add('sq-running')
      status.textContent = '将活动二维码放入框内'
      frame(ticket)
    } catch (e) {
      if (ticket !== gen || closed) return
      stop()
      status.textContent =
        e?.name === 'NotAllowedError'
          ? '相机权限未开启，请选择二维码图片'
          : '当前无法使用相机，请选择二维码图片'
      retry.hidden = false
    }
  }
  file.addEventListener('click', () => {
    selecting = true
    stop()
    status.textContent = '选择一张含活动二维码的图片'
    retry.hidden = false
  })
  file.addEventListener('cancel', () => {
    selecting = false
    if (!closed) status.textContent = '可重新开启相机或选择图片'
  })
  file.addEventListener('change', async () => {
    if (closed) return
    selecting = false
    stop()
    const item = file.files?.[0],
      ticket = gen
    file.value = ''
    retry.hidden = false
    if (!item) return
    if (item.size > 20 * 1024 * 1024) {
      status.textContent = '请选择小于 20 MB 的图片'
      return
    }
    status.textContent = '正在本机识别图片…'
    const src = URL.createObjectURL(item)
    try {
      const img = new Image()
      await new Promise((resolve, reject) => {
        img.onload = resolve
        img.onerror = reject
        img.src = src
      })
      if (ticket !== gen || closed) return
      let raw = read(img, img.naturalWidth, img.naturalHeight, 1700)
      if (!raw) raw = read(img, img.naturalWidth, img.naturalHeight, 960)
      if (!accept(raw)) status.textContent = '未识别到签序活动，请选择清晰的邀请二维码'
    } catch {
      if (!closed && ticket === gen) status.textContent = '图片无法读取，请换一张二维码图片'
    } finally {
      URL.revokeObjectURL(src)
    }
  })
  el('.sq-number').onclick = () => {
    close()
    manual()
  }
  el('.sq-close').onclick = close
  retry.onclick = () => {
    selecting = false
    camera()
  }
  el('.sq-close').focus()
  window.addEventListener('keydown', escape)
  window.addEventListener('pagehide', close)
  window.addEventListener('hashchange', close)
  document.addEventListener('visibilitychange', visibility)
  camera()
}
