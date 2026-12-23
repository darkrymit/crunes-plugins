/**
 * Supported language extensions.
 */
export const EXT_MAP = {
  '.java': 'brace',
  '.kt': 'brace',
  '.scala': 'brace',
  '.ts': 'brace',
  '.tsx': 'brace',
  '.js': 'brace',
  '.jsx': 'brace',
  '.mjs': 'brace',
  '.cjs': 'brace',
  '.go': 'brace',
  '.rs': 'brace',
  '.c': 'brace',
  '.cpp': 'brace',
  '.h': 'brace',
  '.cs': 'brace',
  '.py': 'python',
}

function extname(filename) {
  if (!filename) return ''
  const base = filename.split(/[/\\]/).pop() || ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot).toLowerCase() : ''
}

export function cleanEmptyLines(text) {
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * Index of the last character of the string's closing quote, or of the `${` that interrupts a template.
 * -1 when neither is on this line.
 */
function stringEnd(line, from, quote) {
  for (let j = from; j < line.length; j++) {
    if (line[j] === '\\') j++
    else if (line.startsWith(quote, j)) return j + quote.length - 1
    else if (quote === '`' && line.startsWith('${', j)) return j + 1
  }
  return -1
}

/**
 * Index of the closing slash of a regex literal opening at `start`, or -1 when that slash is not one.
 * Told from division by what stands before it. `<` and `}` are left out, and `/>` refused, because of JSX tags.
 */
function regexEnd(line, start) {
  const before = line.slice(0, start).trimEnd()
  if (line[start + 1] === '>') return -1
  if (before && !/(?:[(,=:[!&|?{;+\-*%~^]|=>|\b(?:return|typeof|case|in|of|void|delete|throw|await|yield|else|do))$/.test(before)) return -1
  let inClass = false
  for (let j = start + 1; j < line.length; j++) {
    const c = line[j]
    if (c === '\\') j++
    else if (c === '[') inClass = true
    else if (c === ']') inClass = false
    else if (c === '/' && !inClass) return j
  }
  return -1
}

/**
 * Position of the `)` closing the parameter list around the `{` at line `i`, column `j`, or null when that brace
 * is not inside one. A parameter list is told from call arguments by the body or arrow that follows it.
 */
function paramsEnd(lines, i, j) {
  if (/(?:\)|=>)\s*$/.test(lines[i].slice(0, j))) return null // this brace is itself a body
  let depth = 0
  for (let l = i; l < lines.length; l++) {
    const line = lines[l]
    for (let k = l === i ? j : 0; k < line.length; k++) {
      const c = line[k]
      if (c === '"' || c === "'" || c === '`') {
        k = stringEnd(line, k + 1, c)
        if (k === -1 || line[k] !== c) return null
      } else if (c === '/' && line[k + 1] === '/') {
        break
      } else if (c === '/' && line[k + 1] === '*') {
        k = line.indexOf('*/', k + 2) + 1
        if (k === 0) return null
      } else if (c === '/') {
        const end = regexEnd(line, k)
        if (end !== -1) k = end
      } else if (c === '{' || c === '(' || c === '[') {
        depth++
      } else if (c === '}' || c === ')' || c === ']') {
        if (--depth < 0) return c === ')' && /^\s*(?::.*)?(?:\{|=>)/.test(line.slice(k + 1)) ? { line: l, col: k } : null
      }
    }
  }
  return null
}

/**
 * Collapse brace-enclosed method/function bodies into `{ /* ... *\/ }`.
 * Preserves annotations, decorators, signatures, interfaces, and class bodies.
 * Supports stripping comments and imports by default (opt-in via options).
 */
export function outlineBrace(source, options = {}) {
  const keepComments = !!options.comments
  const keepImports = !!options.imports

  const lines = source.split(/\r?\n/)
  const result = []

  let braceDepth = 0
  let inBlockComment = false
  let openQuote = ''
  const templates = [] // brace depth at each `${` still open, so its `}` resumes the template
  let skippingBody = false
  let skipUntilDepth = 0
  let params = null // where the parameter list being read ends; braces before it are not bodies

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    // Only templates and text blocks span lines; any other quote still open was misread and must not eat the file.
    if ((openQuote === '"' || openQuote === "'") && !lines[i - 1].endsWith('\\')) openQuote = ''

    if (skippingBody) {
      for (let j = 0; j < rawLine.length; j++) {
        const c = rawLine[j]
        const prev = j > 0 ? rawLine[j - 1] : ''

        if (inBlockComment) {
          if (prev === '*' && c === '/') inBlockComment = false
          continue
        }
        if (openQuote) {
          const end = stringEnd(rawLine, j, openQuote)
          if (end === -1) break
          if (openQuote === '`' && rawLine[end] === '{') templates.push(braceDepth)
          openQuote = ''
          j = end
          continue
        }

        if (c === '"' || c === "'" || c === '`') {
          openQuote = rawLine.startsWith('"""', j) ? '"""' : c
          j += openQuote.length - 1
        } else if (c === '/' && rawLine[j + 1] === '*') {
          inBlockComment = true
          j++
        } else if (c === '/' && rawLine[j + 1] === '/') {
          break
        } else if (c === '/') {
          const end = regexEnd(rawLine, j)
          if (end !== -1) j = end
        } else if (c === '}' && templates.at(-1) === braceDepth) {
          templates.pop()
          openQuote = '`'
        } else if (c === '{') {
          braceDepth++
        } else if (c === '}') {
          braceDepth--
          if (braceDepth <= skipUntilDepth) {
            skippingBody = false
            break
          }
        }
      }
      continue
    }

    if (!keepImports) {
      if (
        trimmed.startsWith('import ') ||
        trimmed.startsWith('export * from') ||
        (trimmed.startsWith('package ') === false && /^import\s*\(/.test(trimmed)) ||
        trimmed.startsWith('use ') ||
        /^const\s+.*=\s*require\(/.test(trimmed) ||
        /^let\s+.*=\s*require\(/.test(trimmed) ||
        /^var\s+.*=\s*require\(/.test(trimmed)
      ) {
        continue
      }
    }

    if (!keepComments) {
      if (inBlockComment) {
        if (trimmed.includes('*/')) {
          inBlockComment = false
        }
        continue
      }
      if (trimmed.startsWith('/*')) {
        if (!trimmed.includes('*/')) {
          inBlockComment = true
        }
        continue
      }
      if (trimmed.startsWith('*') || trimmed.startsWith('//')) {
        continue
      }
    }

    let opensBody = false
    let openBraceIdx = -1

    for (let j = 0; j < rawLine.length; j++) {
      const c = rawLine[j]
      const prev = j > 0 ? rawLine[j - 1] : ''
      if (params && i === params.line && j >= params.col) params = null

      if (inBlockComment) {
        if (prev === '*' && c === '/') inBlockComment = false
        continue
      }
      if (openQuote) {
        const end = stringEnd(rawLine, j, openQuote)
        if (end === -1) break
        if (openQuote === '`' && rawLine[end] === '{') templates.push(braceDepth)
        openQuote = ''
        j = end
        continue
      }

      if (c === '"' || c === "'" || c === '`') {
        openQuote = rawLine.startsWith('"""', j) ? '"""' : c
        j += openQuote.length - 1
      } else if (c === '/' && rawLine[j + 1] === '*') {
        inBlockComment = true
        j++
      } else if (c === '/' && rawLine[j + 1] === '/') {
        break
      } else if (c === '/') {
        const end = regexEnd(rawLine, j)
        if (end !== -1) j = end
      } else if (c === '}' && templates.at(-1) === braceDepth) {
        templates.pop()
        openQuote = '`'
      } else if (c === '{') {
        braceDepth++
        const prefix = rawLine.slice(0, j).trim()
        const isTypeDecl = /\b(class|interface|enum|record|struct|trait|impl|namespace|module)\b/.test(prefix)
        const isControlFlow = /\b(if|else|switch|try|catch|finally|for|while|do)\b/.test(prefix)

        if (
          templates.length === 0 &&
          !isTypeDecl &&
          !isControlFlow &&
          (braceDepth >= 2 ||
            /\b(function|fn|func|def|void|int|bool|string|public|private|protected|async|static)\b/.test(prefix) ||
            prefix.includes(')'))
        ) {
          if (!params) params = paramsEnd(lines, i, j)
          if (params) continue
          opensBody = true
          openBraceIdx = j
          skipUntilDepth = braceDepth - 1
          break
        }
      } else if (c === '}') {
        braceDepth--
      }
    }

    if (opensBody && openBraceIdx !== -1) {
      const rest = rawLine.slice(openBraceIdx + 1)
      const prefix = rawLine.slice(0, openBraceIdx)
      result.push(`${prefix}{ /* ... */ }`)
      if (!rest.includes('}')) {
        skippingBody = true
      }
    } else {
      result.push(rawLine)
    }
  }

  return cleanEmptyLines(result.join('\n'))
}

/**
 * Collapse Python function and method bodies into `...`.
 * Preserves classes, `@decorators`, function signatures, return types.
 * Supports stripping docstrings/comments and imports by default.
 */
export function outlinePython(source, options = {}) {
  const keepComments = !!options.comments
  const keepImports = !!options.imports

  const lines = source.split(/\r?\n/)
  const result = []

  let inDocstring = false
  let docstringQuote = ''
  let skippingIndent = -1

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    if (trimmed.length === 0) {
      if (skippingIndent === -1) result.push('')
      continue
    }

    const indent = rawLine.search(/\S/)

    if (skippingIndent !== -1) {
      if (indent > skippingIndent) {
        continue
      } else {
        skippingIndent = -1
      }
    }

    if (!keepImports) {
      if (trimmed.startsWith('import ') || trimmed.startsWith('from ')) {
        continue
      }
    }

    if (!keepComments && trimmed.startsWith('#')) {
      continue
    }

    if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
      const quote = trimmed.slice(0, 3)
      if (inDocstring) {
        if (trimmed.endsWith(quote)) inDocstring = false
      } else {
        if (trimmed.length > 3 && trimmed.slice(3).includes(quote)) {
          // One-line docstring
        } else {
          inDocstring = true
          docstringQuote = quote
        }
      }
      if (keepComments) result.push(rawLine)
      continue
    }

    if (inDocstring) {
      if (trimmed.includes(docstringQuote)) inDocstring = false
      if (keepComments) result.push(rawLine)
      continue
    }

    if (/^def\s+/.test(trimmed) || /^\s+def\s+/.test(rawLine)) {
      result.push(rawLine)
      if (trimmed.endsWith(':')) {
        const nextIndent = indent + 4
        const indentStr = ' '.repeat(nextIndent)
        result.push(`${indentStr}...`)
        skippingIndent = indent
      }
      continue
    }

    result.push(rawLine)
  }

  return cleanEmptyLines(result.join('\n'))
}

export function isSupported(filename) {
  return extname(filename) in EXT_MAP
}

/**
 * Outline content based on language or filename with options.
 */
export function outlineSource(content, filename, options = {}) {
  const ext = extname(filename)
  const langMode = EXT_MAP[ext] || 'brace'

  if (langMode === 'python') {
    return outlinePython(content, options)
  }
  return outlineBrace(content, options)
}
