import { archive, fs, os, rune, section, shell } from '@utils'
import {
  buildGalleryTimeline,
  buildTimeline,
  extractGalleryMeta,
  flattenEntries,
  frameName,
  frameSeconds,
  parseVtt,
  pickFrameTimes,
  resolveProfile,
  slideName,
  stamp,
  summarizeSegments,
  formatOverview,
} from './media.js'

const FRAME_WIDTH_PX = 720
const STANDARD_STREAM_FORMAT = 'bv*[height<=720]+ba/b[height<=720]/b'
const IMAGE_FILE_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i

function q(arg) {
  const s = String(arg)
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function joinPath(...parts) {
  return parts
    .filter(Boolean)
    .map((s, i) => (i === 0 ? String(s).replace(/[/\\]+$/, '') : String(s).replace(/^[/\\]+|[/\\]+$/g, '')))
    .filter(Boolean)
    .join('/')
}

async function hasBin(bin) {
  const checkCmd = os.platform === 'win32' ? 'where.exe' : 'which'
  const res = await shell.exec(`${checkCmd} ${bin}`, { throw: false })
  return res.exitCode === 0 && Boolean(res.stdout.trim())
}

async function getYtDlpPrefix() {
  if (await hasBin('yt-dlp')) return 'yt-dlp'
  if (await hasBin('uvx')) return 'uvx yt-dlp'
  if (await hasBin('uv')) return 'uv run yt-dlp'
  return null
}

async function runYtDlp(args) {
  const prefix = await getYtDlpPrefix()
  if (!prefix) {
    throw new Error('yt-dlp not found on PATH or via uvx. Install yt-dlp or uv.')
  }
  const cmd = `${prefix} ${args.map(q).join(' ')}`
  const res = await shell.exec(cmd, { throw: false, timeout: 180000 })
  if (res.exitCode !== 0) {
    throw new Error(`${prefix} exited with code ${res.exitCode}: ${(res.stderr || res.stdout || '').trim()}`)
  }
  return res.stdout
}

async function getGalleryDlPrefix() {
  if (await hasBin('gallery-dl')) return 'gallery-dl'
  if (await hasBin('uvx')) return 'uvx gallery-dl'
  if (await hasBin('uv')) return 'uv run gallery-dl'
  return null
}

async function runGalleryDl(args) {
  const prefix = await getGalleryDlPrefix()
  if (!prefix) {
    throw new Error('gallery-dl not found on PATH or via uvx. Install gallery-dl or uv.')
  }
  const cmd = `${prefix} ${args.map(q).join(' ')}`
  const res = await shell.exec(cmd, { throw: false, timeout: 180000 })
  if (res.exitCode !== 0) {
    throw new Error(`${prefix} exited with code ${res.exitCode}: ${(res.stderr || res.stdout || '').trim()}`)
  }
  return res.stdout
}

async function extractSingleFrame(videoPath, outDir, seconds) {
  if (!(await hasBin('ffmpeg'))) {
    throw new Error('ffmpeg not found on PATH. Install ffmpeg to extract frames.')
  }
  const framesDir = joinPath(outDir, 'frames')
  await fs.mkdir(framesDir)
  const targetPath = joinPath(framesDir, frameName(seconds))
  const cmd = [
    'ffmpeg',
    '-y',
    '-loglevel',
    'error',
    '-ss',
    String(seconds),
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-vf',
    `scale=${FRAME_WIDTH_PX}:-2`,
    '-q:v',
    '3',
    targetPath,
  ]
    .map((a, i) => (i === 0 ? a : q(a)))
    .join(' ')
  const res = await shell.exec(cmd, { throw: false })
  if (res.exitCode !== 0) {
    throw new Error(`ffmpeg exited with code ${res.exitCode}: ${(res.stderr || res.stdout || '').trim()}`)
  }
  return targetPath
}

async function transcribeWithWhisper(videoPath, model = 'medium') {
  const scriptPath = (await fs.resolve('@plugin/scripts/transcribe.py')).replace(/\\/g, '/')
  if (!(await fs.exists('@plugin/scripts/transcribe.py'))) {
    throw new Error(`transcribe.py script not found at ${scriptPath}`)
  }
  const prefix = (await hasBin('uv'))
    ? 'uv run --with faster-whisper --with av python -X utf8 -I'
    : 'python -X utf8 -I'
  const res = await shell.exec(`${prefix} ${q(scriptPath)} ${q(videoPath)}`, {
    env: { WHISPER_MODEL: model, HF_HUB_DISABLE_SYMLINKS_WARNING: '1' },
    throw: false,
    timeout: 1800000,
  })
  if (res.exitCode !== 0) {
    throw new Error(`transcribe exited with code ${res.exitCode}: ${(res.stderr || res.stdout || '').trim()}`)
  }
  return JSON.parse(res.stdout)
}

async function resolveScript(relPath) {
  try {
    if (await fs.exists(`@plugin/${relPath}`)) {
      return await fs.resolve(`@plugin/${relPath}`)
    }
  } catch (_) {}
  const local = `.crunes/runes/media/${relPath}`
  if (await fs.exists(local)) return await fs.resolve(local)
  throw new Error(`Script not found: ${relPath}`)
}

async function ocrSlides(framesDir) {
  const scriptPath = (await resolveScript('scripts/ocr.py')).replace(/\\/g, '/')
  const prefix = (await hasBin('uv'))
    ? 'uv run --with rapidocr-onnxruntime --with pillow python -X utf8 -I'
    : 'python -X utf8 -I'
  const res = await shell.exec(`${prefix} ${q(scriptPath)} ${q(framesDir)}`, {
    env: { HF_HUB_DISABLE_SYMLINKS_WARNING: '1' },
    throw: false,
    timeout: 600000,
  })
  if (res.exitCode !== 0) {
    throw new Error(`ocr exited with code ${res.exitCode}: ${(res.stderr || res.stdout || '').trim()}`)
  }
  return JSON.parse(res.stdout)
}

/** A place as a full path when written with `~` or `..`, which programs and permission checks do not follow. */
async function place(p) {
  if (!/^~([\\/]|$)/.test(p) && !p.split(/[\\/]/).includes('..')) return p
  return (await fs.resolve(p)).replace(/\\/g, '/')
}

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('download', 'Download video and metadata without transcription or frame extraction', c => {
      c.positional('<source>', 'Video URL or local file')
       .option('-o, --out <dir>', 'Output directory for downloaded video and metadata')
       .option('--subtitles', 'Fetch remote subtitles (.vtt) if available', false)
       .option('--format <fmt>', 'Stream format selector for yt-dlp', STANDARD_STREAM_FORMAT)
       .option('--dry-run', 'Show planned actions without downloading', false)
    })
    .command('list', 'List a TikTok or YouTube creator videos without downloading', c => {
      c.positional('<profile>', 'Profile URL or handle (with --platform)')
       .option('--platform <name>', 'Platform for bare handle: tiktok or youtube')
    })
    .command('prep', 'Prepare video from URL or local file into timeline and keyframes', c => {
      c.positional('<source>', 'Video URL or local file')
       .option('-o, --out <dir>', 'Output directory for media, timeline, and frames')
       .option('--fps <rate>', 'Frame extraction rate', '1')
       .option('--max-frames <n>', 'Maximum keyframe extraction budget', '60')
       .option('--filler <seconds>', 'Filler frame interval in seconds', '5.0')
       .option('--whisper', 'Force faster-whisper transcription even when subtitles exist', false)
       .option('--skip-frames', 'Skip ffmpeg frame extraction', false)
       .option('--skip-ocr', 'Skip OCR text detection on gallery slides', false)
       .option('--pack <file>', 'Package output into a .mcf zip archive')
       .option('--format <fmt>', 'Stream format selector for yt-dlp', STANDARD_STREAM_FORMAT)
       .option('--dry-run', 'Show planned actions without downloading or extracting', false)
    })
    .command('pack', 'Pack a prepared media folder into a portable .mcf zip archive', c => {
      c.positional('<dir>', 'Prepared media folder')
       .option('-o, --out <file>', 'Output .mcf archive path')
    })
    .command('unpack', 'Unpack a .mcf zip archive into a target directory', c => {
      c.positional('<archive>', 'Input .mcf archive path')
       .option('-o, --out <dir>', 'Destination directory')
    })
    .command('frames', 'Extract dense frame sequence from a time range', c => {
      c.positional('<video>', 'Local video file')
       .option('-o, --out <dir>', 'Output directory for extracted frames')
       .option('--from <seconds>', 'Range start in seconds')
       .option('--to <seconds>', 'Range end in seconds')
       .option('--fps <rate>', 'Frames per second', '1')
       .option('--max <n>', 'Maximum safety frame cap', '120')
    })
    .command('transcribe', 'Transcribe audio track of local video using faster-whisper', c => {
      c.positional('<video>', 'Local video file')
       .option('-o, --out <file>', 'Output JSON file path')
       .option('-m, --model <model>', 'Whisper model name', 'medium')
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command
  parsed = { ...parsed }
  for (const key of ['source', 'video', 'dir', 'archive', 'out', 'pack']) {
    if (typeof parsed[key] === 'string' && !/^https?:/i.test(parsed[key])) parsed[key] = await place(parsed[key])
  }

  if (cmd === 'list') {
    const resolved = resolveProfile(parsed.profile, parsed.platform)
    if (resolved.error) throw new Error(resolved.error)
    const stdout = await runYtDlp(['--flat-playlist', '--no-warnings', '-J', resolved.url])
    const entries = flattenEntries(JSON.parse(stdout))
    if (entries.length === 0) return [section.create('media:list', { type: 'markdown', content: 'No entries found.', entries })]
    return [section.create('media:list', {
      type: 'table',
      columns: ['ID', 'Seconds', 'Title', 'URL'],
      rows: entries.map(e => [e.id || '', e.duration ?? null, e.title || '', e.url || '']),
      entries,
    })]
  }

  if (cmd === 'pack') {
    if (!parsed.out) throw new Error('-o, --out <file> is required')
    if (!(await fs.exists(parsed.dir))) throw new Error(`Source directory not found: ${parsed.dir}`)
    await archive.zip(parsed.dir, parsed.out)
    return [section.create('media:pack', { type: 'markdown', content: `Packed ${parsed.dir} → ${parsed.out}` })]
  }

  if (cmd === 'unpack') {
    if (!parsed.out) throw new Error('-o, --out <dir> is required')
    if (!(await fs.exists(parsed.archive))) throw new Error(`Archive not found: ${parsed.archive}`)
    await archive.unzip(parsed.archive, parsed.out)
    return [section.create('media:unpack', { type: 'markdown', content: `Unpacked ${parsed.archive} → ${parsed.out}` })]
  }

  if (cmd === 'frames') {
    if (!parsed.out) throw new Error('-o, --out <dir> is required')
    const from = parseFloat(parsed.from)
    const to = parseFloat(parsed.to)
    const fps = parseFloat(parsed.fps) || 1.0
    const max = parseInt(parsed.max, 10) || 120
    if (isNaN(from) || isNaN(to) || from < 0 || to <= from) {
      throw new Error('--from <seconds> and --to <seconds> must be positive numbers with to > from')
    }
    if (fps > 10) throw new Error('--fps can be at most 10: frame names hold tenths of a second')
    const times = frameSeconds(from, to, fps)
    const count = times.length
    if (count > max) {
      throw new Error(`Range requires ${count} frames, exceeding cap of ${max}. Narrow range or reduce --fps.`)
    }
    if (!(await fs.exists(parsed.video))) throw new Error(`Video source not found: ${parsed.video}`)
    await fs.mkdir(parsed.out)
    const extracted = []
    for (const s of times) {
      extracted.push(await extractSingleFrame(parsed.video, parsed.out, s))
    }
    return [
      section.create('media:frames', {
        type: 'markdown',
        content: `Extracted ${extracted.length} frames into ${joinPath(parsed.out, 'frames')}`,
        frames: extracted,
      }),
    ]
  }

  if (cmd === 'transcribe') {
    if (!(await fs.exists(parsed.video))) throw new Error(`Video source not found: ${parsed.video}`)
    const transcript = await transcribeWithWhisper(parsed.video, parsed.model || 'medium')
    if (parsed.out) {
      await fs.write(parsed.out, JSON.stringify(transcript, null, 2))
      return [section.create('media:transcribe', { type: 'markdown', content: `Transcript saved to ${parsed.out}`, transcript })]
    }
    return [section.create('media:transcribe', { type: 'json', value: transcript })]
  }

  if (cmd === 'download' || cmd === 'prep') {
    if (!parsed.out) throw new Error('-o, --out <dir> is required')
    const isUrl = /^https?:\/\//i.test(parsed.source)
    if (parsed['dry-run'] || parsed.dryRun) {
      const lines = [
        `Media ${cmd} (dry-run): ${parsed.source}`,
        `  Target directory: ${parsed.out}`,
        `  Format: ${parsed.format || STANDARD_STREAM_FORMAT}`,
      ]
      return [section.create(`media:${cmd}`, { type: 'markdown', content: lines.join('\n') })]
    }

    // What is already in the folder is reused, so one holding another source would mix the two.
    const priorMeta = await fs.read(joinPath(parsed.out, 'meta.json'), { throw: false })
    if (priorMeta) {
      let prior = null
      try {
        prior = JSON.parse(priorMeta).source
      } catch (_) {}
      if (prior && prior !== parsed.source) {
        throw new Error(`${parsed.out} already holds ${prior}; pass another --out for ${parsed.source}`)
      }
    }

    await fs.mkdir(parsed.out)
    const videoTarget = joinPath(parsed.out, 'source.mp4')
    const slidesDir = joinPath(parsed.out, 'slides')
    const findMedia = async () => {
      if (await fs.exists(videoTarget)) return videoTarget
      const found = (await fs.glob('source.*', { cwd: parsed.out })).filter(f => !/\.(json|vtt|part|ytdl)$/i.test(f))
      return found.length > 0 ? joinPath(parsed.out, found[0]) : null
    }
    const findSlides = async () => {
      if (!(await fs.exists(slidesDir))) return []
      const found = await fs.glob('*', { cwd: slidesDir })
      return found.filter(f => IMAGE_FILE_RE.test(f)).sort()
    }
    let mediaTarget = await findMedia()
    let slides = await findSlides()
    let meta = { source: parsed.source, is_url: isUrl, created_at: new Date().toISOString() }

    const downloadGallery = async () => {
      await fs.mkdir(slidesDir)
      await runGalleryDl([
        '--quiet',
        '--no-part',
        '--write-info-json',
        '-D',
        slidesDir,
        '-f',
        '{num:>03}.{extension}',
        parsed.source,
      ])
      slides = await findSlides()
      if (slides.length === 0) {
        throw new Error(`gallery-dl downloaded no images from ${parsed.source}`)
      }
      const infoPath = joinPath(slidesDir, 'info.json')
      if (await fs.exists(infoPath)) {
        try {
          const rawGalleryInfo = JSON.parse(await fs.read(infoPath))
          meta = { ...meta, ...extractGalleryMeta(rawGalleryInfo, parsed.source) }
        } catch (_) {}
      }
      meta = {
        ...meta,
        media_type: 'gallery',
        slide_count: slides.length,
        webpage_url: meta.webpage_url || parsed.source,
      }
    }

    if (isUrl) {
      const isPhotoRoute = /^https?:\/\/([^/]+\.)?tiktok\.com\/.*\/photo\//i.test(parsed.source)
      if (!isPhotoRoute) {
        try {
          const infoStdout = await runYtDlp(['--no-playlist', '--no-warnings', '--skip-download', '--dump-single-json', parsed.source])
          const rawInfo = JSON.parse(infoStdout)
          meta = {
            ...meta,
            id: rawInfo.id || null,
            title: rawInfo.title || null,
            uploader: rawInfo.uploader || rawInfo.channel || null,
            duration: rawInfo.duration || null,
            webpage_url: rawInfo.webpage_url || parsed.source,
          }
        } catch (_) {}
      }

      if (!mediaTarget && slides.length === 0) {
        if (isPhotoRoute) {
          await downloadGallery()
        } else {
          try {
            await runYtDlp([
              '--no-playlist',
              '--no-warnings',
              '--quiet',
              '-f',
              parsed.format || STANDARD_STREAM_FORMAT,
              '--merge-output-format',
              'mp4',
              '-o',
              joinPath(parsed.out, 'source.%(ext)s'),
              parsed.source,
            ])
            mediaTarget = (await findMedia()) || videoTarget
          } catch (ytErr) {
            if (/Unsupported URL|No video formats/i.test(ytErr.message)) {
              await downloadGallery()
            } else {
              throw ytErr
            }
          }
        }
      }

      if (slides.length === 0 && (parsed.subtitles || cmd === 'prep')) {
        try {
          await runYtDlp([
            '--no-playlist',
            '--skip-download',
            '--write-auto-sub',
            '--write-sub',
            '--sub-lang',
            'en.*,uk.*,ru.*,en',
            '--sub-format',
            'vtt',
            '-o',
            joinPath(parsed.out, 'subs.%(ext)s'),
            parsed.source,
          ])
        } catch (_) {}
      }
    } else {
      if (!(await fs.exists(parsed.source))) throw new Error(`Local video not found: ${parsed.source}`)
      // The type stays, as it tells a video, which has frames, from sound alone.
      mediaTarget = joinPath(parsed.out, `source${/\.\w+$/.exec(parsed.source)?.[0].toLowerCase() ?? '.mp4'}`)
      if (parsed.source !== mediaTarget) await fs.copy(parsed.source, mediaTarget)
    }

    await fs.write(joinPath(parsed.out, 'meta.json'), JSON.stringify(meta, null, 2))
    if (cmd === 'download') {
      const msg =
        slides.length > 0
          ? `Downloaded gallery (${slides.length} slides) to ${parsed.out}`
          : `Downloaded media to ${parsed.out}`
      return [section.create('media:download', { type: 'markdown', content: msg, meta })]
    }

    if (slides.length > 0) {
      const framesDir = joinPath(parsed.out, 'frames')
      await fs.mkdir(framesDir)
      const frameNames = []
      for (let i = 0; i < slides.length; i++) {
        const ext = slides[i].split('.').pop() || 'jpg'
        const targetName = slideName(i + 1, ext)
        await fs.copy(joinPath(slidesDir, slides[i]), joinPath(framesDir, targetName))
        frameNames.push(targetName)
      }

      let ocrByFile = new Map()
      if (!(parsed['skip-ocr'] || parsed.skipOcr)) {
        const ocrOut = await ocrSlides(framesDir)
        for (const item of ocrOut.slides || []) {
          ocrByFile.set(item.file, item.text || '')
        }
      }

      const slideEntries = frameNames.map(file => ({ file, text: ocrByFile.get(file) || '' }))
      const timeline = buildGalleryTimeline(slideEntries)
      await fs.write(joinPath(parsed.out, 'timeline.md'), timeline)

      const textSegments = slideEntries.filter(s => s.text.trim()).map(s => ({ text: s.text }))
      const summary = summarizeSegments(textSegments)
      const overview = formatOverview(meta, summary)
      await fs.write(joinPath(parsed.out, 'overview.md'), overview)

      if (parsed.pack) {
        await archive.zip(parsed.out, parsed.pack)
      }

      return [
        section.create('media:prep', {
          type: 'markdown',
          content: `Prepared ${parsed.out} (${slideEntries.length} slides)\n\n${overview}`,
          meta,
          overview: summary,
        }),
      ]
    }

    let transcript = null
    if (!parsed.whisper) {
      const vtts = await fs.glob('subs*.vtt', { cwd: parsed.out })
      if (vtts.length > 0) {
        transcript = parseVtt(await fs.read(joinPath(parsed.out, vtts[0])))
      }
    }
    if (!transcript) {
      transcript = await transcribeWithWhisper(mediaTarget, 'medium')
    }

    const durationS = transcript.duration_s || meta.duration || 0
    const isVideo = /\.(mp4|mkv|webm|mov|avi)$/i.test(mediaTarget)
    const times = isVideo
      ? pickFrameTimes(transcript.segments || [], durationS, {
          fillerInterval: parseFloat(parsed.filler) || 5.0,
          maxFrames: parseInt(parsed['max-frames'] ?? parsed.maxFrames, 10) || 60,
        })
      : []

    if (isVideo && !(parsed['skip-frames'] || parsed.skipFrames)) {
      for (const t of times) {
        await extractSingleFrame(mediaTarget, parsed.out, t.at)
      }
    }

    const timeline = buildTimeline(transcript.segments || [], times)
    await fs.write(joinPath(parsed.out, 'timeline.md'), timeline)

    const summary = summarizeSegments(transcript.segments || [])
    const overview = formatOverview(meta, summary)
    await fs.write(joinPath(parsed.out, 'overview.md'), overview)

    if (parsed.pack) {
      await archive.zip(parsed.out, parsed.pack)
    }

    return [
      section.create('media:prep', {
        type: 'markdown',
        content: `Prepared ${parsed.out} (${times.length} frames, ${stamp(durationS)})\n\n${overview}`,
        meta,
        overview: summary,
      }),
    ]
  }

  throw new Error('use one of: download, list, prep, pack, unpack, frames, transcribe')
}
