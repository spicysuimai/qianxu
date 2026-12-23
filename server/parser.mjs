import { check } from './proof-core.mjs'
/** Decode the HTTP body before ordinary JSON.parse can collapse repeated keys.
 * Return the original object (including its {bundle} envelope). */
export function parseProofJSON(input) {
  check(Buffer.byteLength(input) <= 6 * 1048576, '验签材料过大', 4)
  const text =
    typeof input === 'string'
      ? input
      : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input)
  const stack = []
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '[' || char === '{') {
      check(stack.length < 32, '验签材料嵌套过深', 4)
      stack.push(new Set())
    } else if (char === ']' || char === '}') stack.pop()
    else if (char === '"') {
      const start = i++
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++
        i++
      }
      let next = i + 1
      while (next < text.length && /\s/.test(text[next])) next++
      if (text[next] === ':') {
        const key = JSON.parse(text.slice(start, i + 1)),
          fields = stack.at(-1)
        check(fields && !fields.has(key), '验签文件包含重复字段', 4)
        fields.add(key)
      }
    }
  }
  return JSON.parse(text, (_key, value, context) => {
    if (typeof value === 'number')
      check(
        Number.isSafeInteger(value) && value >= 0 && context.source === String(value),
        '验签文件数字非规范整数',
        4
      )
    return value
  })
}
