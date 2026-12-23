// Some WeChat JS runtimes do not supply TextEncoder. Only well-formed Unicode
// is accepted here. The caller reads canonical UTF-8 files from the build.
export class TextEncoder {
  encode(text = '') {
    const ascii = encodeURIComponent(text)
    const out = new Uint8Array(ascii.length)
    let at = 0
    for (let i = 0; i < ascii.length; i++) {
      if (ascii[i] === '%') {
        out[at++] = parseInt(ascii.slice(i + 1, i + 3), 16)
        i += 2
      } else out[at++] = ascii.charCodeAt(i)
    }
    return out.slice(0, at)
  }
}
