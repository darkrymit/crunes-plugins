export function stamp(seconds) {
  const total = Math.max(0, Number(seconds) || 0)
  const minutes = Math.floor(total / 60)
  const rest = (total - minutes * 60).toFixed(1).padStart(4, '0')
  return `${String(minutes).padStart(2, '0')}:${rest}`
}

export function frameName(seconds) {
  const s = Math.max(0, Number(seconds) || 0)
  return `t${s.toFixed(1).padStart(6, '0')}.jpg`
}

/** Frame times from `from` to `to`, both included; counted rather than summed so rounding drops none. */
export function frameSeconds(from, to, fps) {
  const count = Math.floor((to - from) * fps + 1e-6) + 1
  return Array.from({ length: count }, (_, i) => Number((from + i / fps).toFixed(3)))
}

export function slideName(index, ext = 'jpg') {
  const n = Math.max(1, Number(index) || 1)
  const cleanExt = String(ext || 'jpg').replace(/^\./, '').toLowerCase() || 'jpg'
  return `slide-${String(n).padStart(2, '0')}.${cleanExt}`
}

export function extractGalleryMeta(info = {}, fallbackUrl = '') {
  const author = info.author && typeof info.author === 'object' ? info.author : {}
  const desc = info.desc || info.description || info.content || null
  const rawTitle = info.title || (desc ? String(desc).split('\n')[0].slice(0, 120) : null)
  const uploader =
    info.uploader ||
    author.nickname ||
    author.uniqueId ||
    info.username ||
    info.user?.username ||
    info.channel ||
    null
  return {
    id: info.id ? String(info.id) : null,
    title: rawTitle || null,
    description: desc || null,
    uploader,
    duration: null,
    webpage_url: info.webpage_url || info.url || fallbackUrl || null,
  }
}

export function buildGalleryTimeline(slides = []) {
  if (!slides.length) return '(no slides)\n'
  const total = slides.length
  return (
    slides
      .map((s, i) => {
        const header = `[slide ${String(i + 1).padStart(2, '0')}/${String(total).padStart(2, '0')}] → frames/${s.file}`
        const body = s.text && s.text.trim() ? s.text.trim() : '(no text detected)'
        return `${header}\n${body}`
      })
      .join('\n\n') + '\n'
  )
}

export function parseTimestamp(str) {
  const clean = str.trim().replace(',', '.')
  const parts = clean.split(':').map(Number)
  if (parts.some(isNaN)) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] || 0
}

export function parseVtt(text) {
  if (!text || typeof text !== 'string') {
    return { segments: [], duration_s: 0, speech_s: 0 }
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const segments = []
  let currentStart = null
  let currentEnd = null
  let currentText = []

  const timeRegex = /((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})/

  // YouTube auto captions time each word and scroll: a cue opens with the lines the cue before it showed.
  const scrolls = /<(?:\d{2}:)?\d{2}:\d{2}\.\d{3}>/.test(text)
  let shown = { lines: [], end: -1 }

  function flush() {
    if (currentStart !== null && currentEnd !== null) {
      const cue = currentText.map(l => l.replace(/<[^>]+>/g, '').trim()).filter(Boolean)
      let repeated = 0
      if (scrolls && currentStart - shown.end < 0.1) {
        for (let n = Math.min(shown.lines.length, cue.length); n > 0 && !repeated; n--) {
          if (shown.lines.slice(-n).join('\n') === cue.slice(0, n).join('\n')) repeated = n
        }
      }
      if (cue.length > 0) shown = { lines: cue, end: currentEnd }
      if (repeated > 0 && repeated === cue.length && segments.length > 0) {
        segments[segments.length - 1].end = Number(currentEnd.toFixed(2))
      }
      const raw = cue.slice(repeated).join(' ')
      if (raw.length > 0) {
        const prev = segments[segments.length - 1]
        if (!prev || prev.text !== raw || Math.abs(prev.start - currentStart) > 0.5) {
          segments.push({
            start: Number(currentStart.toFixed(2)),
            end: Number(currentEnd.toFixed(2)),
            text: raw,
          })
        }
      }
    }
    currentStart = null
    currentEnd = null
    currentText = []
  }

  for (const line of lines) {
    // An empty line ends a cue, so what follows (a cue number, a NOTE block) is not its text. Auto captions
    // hold lines of a single space inside a cue; those do not end it.
    if (line === '') {
      flush()
      continue
    }
    const trimmed = line.trim()
    if (!trimmed) continue

    const match = trimmed.match(timeRegex)
    if (match) {
      flush()
      currentStart = parseTimestamp(match[1])
      currentEnd = parseTimestamp(match[2])
    } else if (currentStart !== null) {
      currentText.push(trimmed)
    }
  }
  flush()

  const duration_s = segments.length > 0 ? segments[segments.length - 1].end : 0
  const speech_s = segments.reduce((sum, s) => sum + (s.end - s.start), 0)

  return {
    segments,
    duration_s: Number(duration_s.toFixed(1)),
    speech_s: Number(speech_s.toFixed(1)),
  }
}

export function pickFrameTimes(segments, durationS, options = {}) {
  const fillerInterval = options.fillerInterval || 5.0
  const maxFrames = options.maxFrames || 60
  const lastFrameS = Math.max(durationS - 0.1, 0)
  const times = []
  let previous = -fillerInterval

  const fillUntil = target => {
    while (target - previous > fillerInterval) {
      previous += fillerInterval
      times.push({ at: Math.min(previous, lastFrameS), segment: null })
    }
  }

  for (const segment of segments) {
    const middle = Math.min((segment.start + segment.end) / 2, lastFrameS)
    fillUntil(middle)
    times.push({ at: middle, segment })
    previous = middle
  }
  fillUntil(lastFrameS)

  if (times.length === 0 && durationS > 0) {
    fillUntil(lastFrameS)
  }

  if (times.length <= maxFrames) return times

  const step = (times.length - 1) / (maxFrames - 1)
  return Array.from({ length: maxFrames }, (_, i) => times[Math.round(i * step)])
}

export function buildTimeline(segments, times) {
  const framed = new Map(times.filter(t => t.segment).map(t => [t.segment, t.at]))
  const lines = [
    ...segments.map(segment => ({ at: segment.start, segment })),
    ...times.filter(t => !t.segment).map(t => ({ at: t.at, segment: null })),
  ].sort((a, b) => a.at - b.at)

  return (
    lines
      .map(({ at, segment }) => {
        if (!segment) {
          const inside = segments.some(s => at >= s.start && at < s.end)
          return `[${stamp(at)}] (${inside ? 'within segment' : 'no speech'}) → frames/${frameName(at)}`
        }
        const frameAt = framed.get(segment)
        const frame = frameAt === undefined ? '' : ` → frames/${frameName(frameAt)}`
        return `[${stamp(at)}] ${segment.text}${frame}`
      })
      .join('\n') + '\n'
  )
}

const PROFILE_PLATFORMS = {
  tiktok: {
    match: /^https?:\/\/(www\.|m\.)?tiktok\.com\/@[\w.-]+\/?$/i,
    fromHandle: handle => `https://www.tiktok.com/@${handle}`,
    forms: 'https://www.tiktok.com/@<handle>',
  },
  youtube: {
    match: /^https?:\/\/(www\.|m\.)?youtube\.com\/(@[\w.-]+|channel\/[\w-]+)\/?$/i,
    fromHandle: handle => `https://www.youtube.com/@${handle}`,
    forms: 'https://www.youtube.com/@<handle>, https://www.youtube.com/channel/<id>',
  },
}

const ACCEPTED_FORMS = Object.values(PROFILE_PLATFORMS).map(p => p.forms).join(', ')

export function resolveProfile(input, platform) {
  const isUrl = /^https?:\/\//i.test(input)

  if (platform && !PROFILE_PLATFORMS[platform]) {
    return { error: `unknown --platform "${platform}"; use ${Object.keys(PROFILE_PLATFORMS).join(' or ')}` }
  }

  if (!isUrl) {
    if (!platform) {
      return { error: `"${input}" is not a URL; pass a profile URL, or a handle with --platform tiktok|youtube` }
    }
    const handle = input.replace(/^@/, '')
    if (!/^[\w.-]+$/.test(handle)) {
      return { error: `"${input}" is not a valid handle` }
    }
    return { platform, url: PROFILE_PLATFORMS[platform].fromHandle(handle) }
  }

  const found = Object.keys(PROFILE_PLATFORMS).find(p => PROFILE_PLATFORMS[p].match.test(input))
  if (!found) {
    return { error: `unsupported URL: ${input}\n  media list accepts: ${ACCEPTED_FORMS}` }
  }
  if (platform && platform !== found) {
    return { error: `--platform ${platform} disagrees with the URL, which is ${found}: ${input}` }
  }
  return { platform: found, url: input }
}

export function flattenEntries(dump) {
  const rows = []
  for (const e of dump.entries || []) {
    if (!e || typeof e !== 'object') continue
    if (e._type === 'playlist' && Array.isArray(e.entries)) {
      rows.push(...flattenEntries(e))
      continue
    }
    rows.push({
      id: e.id || null,
      url: e.url || e.webpage_url || null,
      title: e.title || null,
      views: typeof e.view_count === 'number' ? e.view_count : null,
      duration: typeof e.duration === 'number' ? e.duration : null,
    })
  }
  return rows
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'where', 'while', 'for', 'to', 'of', 'in', 'on',
  'at', 'by', 'from', 'with', 'as', 'into', 'like', 'through', 'after', 'over', 'between', 'out', 'against', 'during',
  'without', 'before', 'under', 'around', 'among', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have',
  'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should', 'may', 'might', 'must', 'can', 'could', 'i',
  'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them', 'my', 'your', 'his', 'its', 'our', 'their',
  'this', 'that', 'these', 'those', 'what', 'which', 'who', 'whom', 'whose', 'why', 'how', 'all', 'any', 'both', 'each',
  'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too',
  'very', 'just', 'now', 'here', 'there', 'also', 'even', 'still', 'get', 'got', 'go', 'going', 'make', 'made', 'one',
  'two', 'three', 'four', 'five', 'about', 'up', 'down', 'off', 'really', 'actually', 'basically', 'thing', 'things',
  'way', 'see', 'know', 'think', 'want', 'need', 'say', 'said', 'says', 'tell', 'told', 'look', 'looks', 'use', 'used',
  'using', 'well', 'right', 'okay', 'ok', 'yeah', 'yes', 'let', 'lets', 'ive', 'youre', 'thats', 'dont', 'doesnt',
  'didnt', 'cant', 'wont', 'theres', 'theyre', 'were', 'im', 'ill', 'youll', 'itll',
])

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
}

function splitIntoSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const punctuated = clean
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length >= 20)
  if (punctuated.length >= 4) return punctuated
  const words = clean.split(/\s+/).filter(Boolean)
  const chunks = []
  for (let i = 0; i < words.length; i += 18) {
    chunks.push(words.slice(i, i + 18).join(' '))
  }
  return chunks
}

/**
 * Extract top keywords and TextRank sentences from transcript segments with zero LLM calls.
 */
export function summarizeSegments(segments, { maxSentences = 4, maxKeywords = 8 } = {}) {
  const fullText = (segments || [])
    .map(s => String(s?.text || '').trim())
    .filter(Boolean)
    .join(' ')
  if (!fullText) return { keywords: [], sentences: [] }

  const counts = new Map()
  for (const w of tokenize(fullText)) {
    counts.set(w, (counts.get(w) || 0) + 1)
  }
  const keywords = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word, count]) => ({ word, count }))

  const sentences = splitIntoSentences(fullText)
  const n = sentences.length
  if (n <= maxSentences) return { keywords, sentences }

  const toks = sentences.map(s => new Set(tokenize(s)))
  const sim = Array.from({ length: n }, () => new Float64Array(n))
  const deg = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let inter = 0
      for (const w of toks[i]) if (toks[j].has(w)) inter++
      const denom = Math.log(toks[i].size + 1) + Math.log(toks[j].size + 1)
      const weight = denom > 0 ? inter / denom : 0
      sim[i][j] = sim[j][i] = weight
      deg[i] += weight
      deg[j] += weight
    }
  }

  let scores = new Float64Array(n).fill(1 / n)
  const damping = 0.85
  for (let iter = 0; iter < 20; iter++) {
    const next = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      let sum = 0
      for (let j = 0; j < n; j++) {
        if (i !== j && deg[j] > 0) sum += (sim[j][i] / deg[j]) * scores[j]
      }
      next[i] = (1 - damping) / n + damping * sum
    }
    scores = next
  }

  const picked = Array.from(scores, (score, idx) => ({ score, idx }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.idx - b.idx)
    .map(x => sentences[x.idx])

  return { keywords, sentences: picked }
}

export function formatOverview(meta = {}, summary = { keywords: [], sentences: [] }) {
  const lines = []
  if (meta.title) lines.push(`# ${meta.title}`)
  else lines.push('# Media Overview')
  const facts = []
  if (meta.uploader) facts.push(`Creator: ${meta.uploader}`)
  if (typeof meta.slide_count === 'number') facts.push(`Slides: ${meta.slide_count}`)
  else if (typeof meta.duration === 'number') facts.push(`Duration: ${stamp(meta.duration)}`)
  if (meta.webpage_url) facts.push(`URL: ${meta.webpage_url}`)
  if (facts.length > 0) lines.push('', facts.join(' · '))
  if (meta.description && meta.description !== meta.title) {
    lines.push('', `**Caption:** ${meta.description}`)
  }
  if (summary.keywords?.length > 0) {
    lines.push('', `**Keywords:** ${summary.keywords.map(k => `${k.word} (${k.count})`).join(', ')}`)
  }
  lines.push('', '## Summary')
  if (summary.sentences?.length > 0) {
    for (const s of summary.sentences) lines.push(`- ${s}`)
  } else {
    lines.push(meta.media_type === 'gallery' ? '- (no text detected)' : '- (no speech segments)')
  }
  return `${lines.join('\n')}\n`
}
