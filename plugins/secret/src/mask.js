const SENSITIVE_KEY =
  /(secret|token|password|passwd|passphrase|requirepass|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credential|auth(?!or(?!i[sz]))|signature|salt|session|oauth|webhook|cookie|dsn|(?:^|[_.-])(?:key|pass)$)/i
const SENSITIVE_CAMEL_KEY = /[a-z0-9](?:Key|Pass)$/
const HIDDEN = '••••'

function isSensitive(name) {
  const clean = String(name).replace(/["']/g, '').trim()
  return SENSITIVE_KEY.test(clean) || SENSITIVE_CAMEL_KEY.test(clean)
}

// Requires a digit, so that prose and identifiers with the same prefix stay readable.
const TOKEN_SHAPE =
  /(?<![A-Za-z0-9])(?:sk[-_]|rk_|pk_live_|gh[pousr]_|github_pat_|glpat-|xox[a-z]-|AIza|AKIA|tvly-|fc-|whsec_|wsec_|SG\.|eyJ)(?=[\w.+/=-]*\d)[\w.+/=-]{12,}/g

const KEY_BLOCK_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY/
const KEY_BLOCK_END = /-----END [A-Z0-9 ]*PRIVATE KEY/
const COMMENTED_ASSIGNMENT = /^(\s*[#;][#;\s]*(?:export\s+)?)([A-Za-z_][\w.-]*)\s*([=:])(.*)$/

function extname(filename) {
  if (!filename) return ''
  const base = filename.split(/[/\\]/).pop() || ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot).toLowerCase() : ''
}

export function maskValue(value) {
  const text = String(value).trim()
  if (!text) return ''
  if (text.length <= 6) return HIDDEN
  return `${text.slice(0, 2)}${'•'.repeat(6)}${text.slice(-2)}`
}

/** Scrub `scheme://user:password@host`, and a token standing alone before the `@` of an http URL. */
export function maskUrlCredentials(value) {
  return (
    String(value)
      // A password may hold an unescaped `@` or `/`; the last alternative covers text with no clear end.
      .replace(
        /(:\/\/)([^:/\s@]*):(?:[^\s/?#"',]*|[^\s"',]*|[^@\s]+)@/gi,
        (_m, slashes, user) => `${slashes}${user}:${HIDDEN}@`
      )
      .replace(/(https?:\/\/)[^:/?#\s@]+@/gi, (_m, scheme) => `${scheme}${HIDDEN}@`)
  )
}

/** Mask `name=value`, `--name value` and `{name: value}` parts of a longer value when the name is sensitive. */
function maskNamedParts(text) {
  const mask = (whole, before, name, between) => (isSensitive(name) ? `${before}${name}${between}${HIDDEN}` : whole)
  const out = text
    .replace(/()(?<![\w.-])([\w.-]+)(\s*=\s*)(?:"[^"]*"|'[^']*'|[^&;\s"']+)/g, mask)
    .replace(/(--)([\w.-]+)(\s+)(?:"[^"]*"|'[^']*'|[^\s"'-][^\s"']*)/g, mask)
  if (!out.includes('{')) return out
  return out.replace(
    /()(?<![\w.-])([\w.-]+)(\\*["']?\s*:\s*)(?:\\+"(?:(?!\\+").)*\\+"|"(?:[^"\\]|\\.)*"|'[^']*'|[^,}\]\s][^,}\]]*)/g,
    mask
  )
}

/** Mask whatever is recognizably secret in free text, whatever it is called. */
export function maskText(text) {
  const raw = String(text)
  if (KEY_BLOCK_BEGIN.test(raw)) return HIDDEN
  return maskNamedParts(maskUrlCredentials(raw)).replace(TOKEN_SHAPE, token => maskValue(token))
}

export function maskFor(key, value) {
  return isSensitive(key) && !KEY_BLOCK_BEGIN.test(value) ? maskValue(value) : maskText(value)
}

function maskComment(line) {
  const match = COMMENTED_ASSIGNMENT.exec(line)
  if (!match || !isSensitive(match[2])) return maskText(line)
  const [, prefix, key, sep, rawVal] = match
  const trimmedVal = rawVal.trim()
  const isQuoted =
    (trimmedVal.startsWith('"') && trimmedVal.endsWith('"')) ||
    (trimmedVal.startsWith("'") && trimmedVal.endsWith("'"))
  // Treat `# Auth: see the wiki` as prose rather than a key=value assignment when `:` has multi-word unquoted text
  if (sep === ':' && !isQuoted && /\s/.test(trimmedVal)) {
    return maskText(line)
  }
  return `${prefix}${key}=${maskFor(key, rawVal)}`
}

export function maskJson(value, key = '', underSecret = false) {
  const hide = underSecret || isSensitive(key)
  if (Array.isArray(value)) return value.map(v => maskJson(v, key, hide))
  if (value && typeof value === 'object') {
    // { name: 'API_KEY', value: '…' }: the sensitive name is itself a value
    const names = Object.entries(value).filter(([k, v]) => /^(name|key)$/i.test(k) && typeof v === 'string')
    const named = names.some(([, v]) => isSensitive(v))
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = maskJson(v, k, hide || (named && /^value$/i.test(k)))
    return out
  }
  if (typeof value === 'number' && hide) return HIDDEN
  if (typeof value === 'string') return hide ? maskFor('secret', value) : maskText(value)
  return value
}

export function parseWantedKeys(key, keys) {
  if (keys) {
    const list = String(keys)
      .split(',')
      .map(k => k.trim().toLowerCase())
      .filter(Boolean)
    return list.length > 0 ? list : null
  }
  if (key) {
    const k = String(key).trim().toLowerCase()
    return k ? [k] : null
  }
  return null
}

export function maskConfig(content, filename, wanted = null) {
  if (extname(filename) === '.json') {
    let parsedJson
    try {
      parsedJson = JSON.parse(content)
    } catch (err) {
      // The parser's own message quotes the file, which can be a secret.
      const at = /position \d+/.exec(err.message)
      throw new Error(`that is not valid JSON${at ? ` (at ${at[0]})` : ''}`)
    }
    const masked = maskJson(parsedJson)
    const filtered =
      wanted && masked && typeof masked === 'object' && !Array.isArray(masked)
        ? Object.fromEntries(Object.entries(masked).filter(([k]) => wanted.includes(k.toLowerCase())))
        : masked
    return JSON.stringify(filtered, null, 2)
  }

  return maskLines(content.split(/\r?\n/), /^\.ya?ml$/.test(extname(filename)), wanted)
}

const endsInBackslash = line => /(?:^|[^\\])(?:\\\\)*\\$/.test(line)

/** Whether `quote` closes in `text`, skipping escaped ones. */
function closes(text, quote) {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text.startsWith(quote, i)) return true
  }
  return false
}

/** The quote a value opens and leaves open for a later line to close, or ''. */
function openedQuote(value, rest) {
  const quote = /^(?:"""|'''|["'])/.exec(value)?.[0]
  if (!quote || closes(value.slice(quote.length), quote)) return ''
  return rest.some(line => closes(line, quote)) ? quote : ''
}

function maskLines(source, isYaml, wanted) {
  const lines = []
  let inKeyBlock = false
  // What still belongs to the sensitive value above: a quoted text, a `\` continuation, or a YAML block.
  let openQuote = ''
  let continued = false
  let block = null // { indent, items }: deeper lines belong to it, and with `items` also `-` lines level with it
  let secretName = false // YAML: the last `name:` was sensitive, so its `value:` is too
  let isWanted = !wanted

  for (const [i, line] of source.entries()) {
    const trimmed = line.trim()
    const indent = line.length - line.trimStart().length

    if (inKeyBlock) {
      inKeyBlock = !KEY_BLOCK_END.test(line)
      continue
    }

    if (block && trimmed && indent <= block.indent && !(block.items && indent === block.indent && /^-(\s|$)/.test(trimmed))) {
      block = null
    }
    if (openQuote || continued || (block && trimmed)) {
      if (openQuote) openQuote = closes(line, openQuote) ? '' : openQuote
      else if (continued) continued = endsInBackslash(line)
      if (isWanted) lines.push(`${line.slice(0, indent)}${HIDDEN}`)
      continue
    }

    inKeyBlock = KEY_BLOCK_BEGIN.test(line) && !KEY_BLOCK_END.test(line)

    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';') || trimmed.startsWith('[')) {
      if (!wanted) lines.push(maskComment(line))
      continue
    }

    const isUrl = /^(?:-\s+)?["']?[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    const match = isUrl ? null : /^([^=:]+)[=:](.*)$/.exec(line)
    const key = match ? match[1].trim() : ''

    // `requirepass value`: a directive without a separator, though its value may hold one
    const directive = /^(\s*)([\w.-]+)\s+\S/.exec(line)
    if (directive && isSensitive(directive[2]) && (!match || /\s/.test(key))) {
      isWanted = !wanted || wanted.includes(directive[2].toLowerCase()) || wanted.includes(key.toLowerCase())
      if (isWanted) lines.push(`${directive[1]}${directive[2]} ${HIDDEN}`)
      continue
    }

    if (!match) {
      if (!wanted) lines.push(maskText(line))
      continue
    }

    const value = match[2].trim()
    const name = key.replace(/^(?:-\s+)+/, '')
    let sensitive = isSensitive(name)
    if (isYaml) {
      if (/^name$/i.test(name)) secretName = isSensitive(value)
      else if (key.startsWith('-')) secretName = false
      else if (/^value$/i.test(name) && secretName) sensitive = true
    }
    if (sensitive && !inKeyBlock) {
      openQuote = openedQuote(value, source.slice(i + 1))
      continued = !openQuote && endsInBackslash(line)
      if (isYaml && /^(?:[|>][-+\d]*\s*(?:#.*)?)?$/.test(value)) block = { indent, items: !value }
    }

    isWanted = !wanted || wanted.includes(key.toLowerCase())
    if (isWanted) lines.push(`${key}=${sensitive ? maskFor('secret', match[2]) : maskText(match[2])}`)
  }

  return lines.join('\n')
}
