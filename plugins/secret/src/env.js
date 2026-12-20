// The value is single-quoted, double-quoted (either may span lines), or runs to ` #` or the line's end.
const ENTRY =
  /^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.-]*)[ \t]*=[ \t]*(?:'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|((?:(?![ \t]#)[^\r\n])*))/gm

// A shorter value is no secret, and replacing it would garble unrelated output.
const MIN_SCRUB_LENGTH = 4

/** Every assignment of an env file as name -> value; the last one wins, as in a shell. */
export function parseEnv(content) {
  const out = new Map()
  for (const [, key, single, double, bare] of String(content).matchAll(ENTRY)) {
    const value = single ?? double?.replace(/\\([\s\S])/g, (_m, c) => (c === 'n' ? '\n' : c)) ?? bare.trim()
    out.set(key, value.startsWith('#') && bare !== undefined ? '' : value)
  }
  return out
}

/** Names from --key and --keys, in their own case: env names are case-sensitive. */
export function keyNames(key, keys) {
  const names = [key, ...String(keys ?? '').split(',')].map(k => String(k ?? '').trim()).filter(Boolean)
  return [...new Set(names)]
}

export function keyStatus(env, name) {
  if (!env.has(name)) return 'missing'
  return env.get(name) ? 'set' : 'empty'
}

/** Replace every given value in the text with `***`. */
export function scrub(text, values) {
  const parts = values
    .flatMap(v => [v, ...v.split(/\r?\n/)])
    .filter(v => v.trim().length >= MIN_SCRUB_LENGTH)
    .sort((a, b) => b.length - a.length)
  return parts.reduce((out, v) => out.replaceAll(v, '***'), String(text))
}
