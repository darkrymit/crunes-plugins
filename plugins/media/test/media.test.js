import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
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
} from '../src/media.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, encoding: 'utf8' })
}

describe('media.js (pure unit)', () => {
  it('formats stamps, frame names, VTT cues, frame times, and timelines', () => {
    assert.equal(stamp(65.2), '01:05.2')
    assert.equal(frameName(12.5), 't0012.5.jpg')

    const vtt = [
      'WEBVTT',
      '',
      '00:00:01.000 --> 00:00:03.000',
      'Hello <b>world</b>',
      '',
      '00:00:10.000 --> 00:00:12.000',
      'Second cue',
    ].join('\n')

    const parsed = parseVtt(vtt)
    assert.equal(parsed.segments.length, 2)
    assert.equal(parsed.segments[0].text, 'Hello world')
    assert.equal(parsed.duration_s, 12)

    const times = pickFrameTimes(parsed.segments, parsed.duration_s, { fillerInterval: 5, maxFrames: 20 })
    assert.ok(times.length >= 2)
    const timeline = buildTimeline(parsed.segments, times)
    assert.match(timeline, /Hello world → frames\/t0002\.0\.jpg/)
  })

  it('reads YouTube auto captions once, though each cue repeats the line before it', () => {
    const vtt = [
      'WEBVTT', 'Kind: captions', 'Language: en', '',
      '00:00:00.160 --> 00:00:02.389 align:start position:0%', ' ', 'hello<00:00:00.320><c> there</c>', '',
      '00:00:02.389 --> 00:00:02.399 align:start position:0%', 'hello there', ' ', '',
      '00:00:02.399 --> 00:00:04.710 align:start position:0%', 'hello there', 'my<00:00:02.560><c> name</c>', '',
      '00:00:04.710 --> 00:00:04.720 align:start position:0%', 'my name', ' ', '',
      '00:00:09.000 --> 00:00:10.000 align:start position:0%', 'my name',
    ].join('\n')
    // The last cue comes after a pause, so there the line was said again.
    assert.deepEqual(parseVtt(vtt).segments, [
      { start: 0.16, end: 2.4, text: 'hello there' },
      { start: 2.4, end: 4.72, text: 'my name' },
      { start: 9, end: 10, text: 'my name' },
    ])
  })

  it('keeps cue numbers out of the text, and text that looks like a number or a note', () => {
    const vtt = 'WEBVTT\n\nNOTE made by hand\n\n1\n00:01.000 --> 00:02.000\nfirst\n\n2\n00:03.000 --> 00:04.000\n42\n\n3\n00:05.000 --> 00:06.000\nNOTEBOOK open\n'
    assert.deepEqual(parseVtt(vtt).segments.map(s => s.text), ['first', '42', 'NOTEBOOK open'])
  })

  it('lists every frame time of a range without losing the last to rounding', () => {
    assert.deepEqual(frameSeconds(0, 0.3, 10).map(s => frameName(s)), ['t0000.0.jpg', 't0000.1.jpg', 't0000.2.jpg', 't0000.3.jpg'])
    assert.equal(frameSeconds(0.1, 0.7, 10).length, 7)
    assert.deepEqual(frameSeconds(5, 7.5, 1), [5, 6, 7])
  })

  it('resolves creator profiles and flattens playlist entries', () => {
    assert.deepEqual(resolveProfile('demo', 'youtube'), {
      platform: 'youtube',
      url: 'https://www.youtube.com/@demo',
    })
    assert.ok(resolveProfile('demo').error)
    assert.equal(
      flattenEntries({
        entries: [
          { _type: 'playlist', entries: [{ id: 'a1', title: 'Clip', duration: 10 }] },
          { id: 'b2', title: 'Direct', view_count: 50 },
        ],
      }).length,
      2
    )
  })

  it('extracts keywords and TextRank summary sentences deterministically', () => {
    const segments = [
      { start: 0, end: 5, text: 'Claude Code skills can make your compiler run faster.' },
      { start: 5, end: 10, text: 'Differential testing compares the compiler against normal runtime output.' },
      { start: 10, end: 15, text: 'Mutation testing plants known bugs into the compiler to verify test coverage.' },
      { start: 15, end: 20, text: 'Remember to subscribe for more updates.' },
      { start: 20, end: 25, text: 'Compiler tests and differential fuzzing caught eleven bugs in production.' },
    ]
    const summary = summarizeSegments(segments, { maxSentences: 2, maxKeywords: 4 })
    assert.equal(summary.sentences.length, 2)
    assert.equal(summary.keywords[0].word, 'compiler')
    const md = formatOverview({ title: 'Test Video', duration: 25 }, summary)
    assert.match(md, /# Test Video/)
    assert.match(md, /\*\*Keywords:\*\* compiler \(4\)/)
    assert.match(md, /## Summary/)
  })

  it('formats gallery slide names, metadata, timelines, and overviews', () => {
    assert.equal(slideName(1, 'JPEG'), 'slide-01.jpeg')
    assert.equal(slideName(13, '.jpg'), 'slide-13.jpg')

    const gMeta = extractGalleryMeta(
      {
        id: 7706105451372416289,
        desc: 'What single line in CLAUDE.md helped most?\n#claude',
        author: { nickname: 'dide', uniqueId: 'dide89355' },
      },
      'https://vt.tiktok.com/ZSsbEWJx1/'
    )
    assert.equal(gMeta.uploader, 'dide')
    assert.equal(gMeta.title, 'What single line in CLAUDE.md helped most?')
    assert.equal(gMeta.webpage_url, 'https://vt.tiktok.com/ZSsbEWJx1/')

    const timeline = buildGalleryTimeline([
      { file: 'slide-01.jpg', text: 'Read all files in one pass.' },
      { file: 'slide-02.jpg', text: '' },
    ])
    assert.match(timeline, /\[slide 01\/02\] → frames\/slide-01\.jpg\nRead all files in one pass\./)
    assert.match(timeline, /\[slide 02\/02\] → frames\/slide-02\.jpg\n\(no text detected\)/)

    const overview = formatOverview(
      { ...gMeta, media_type: 'gallery', slide_count: 2 },
      { keywords: [], sentences: [] }
    )
    assert.match(overview, /Slides: 2/)
    assert.match(overview, /\*\*Caption:\*\*/)
    assert.match(overview, /- \(no text detected\)/)
  })
})

describe('media.rune.js (E2E isolate)', () => {
  it('supports --help, --dry-run, and pack/unpack zip round-trip', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-media-test-'))
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'media'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            media: {
              run: {
                command: '.crunes/runes/media/index.rune.js',
                permissions: { allow: ['fs.read:**', 'fs.write:**', 'fs.glob:**::*'] },
              },
            },
          },
        }),
        'utf8'
      )

      const helpOut = runCrunes(tmp, ['-p', 'run', 'media', '--help'])
      assert.match(helpOut, /download/)
      assert.match(helpOut, /unpack/)

      const dryOut = runCrunes(tmp, ['-p', 'run', 'media', 'download', 'https://example.com/v.mp4', '-o', 'out', '--dry-run'])
      assert.match(dryOut, /dry-run/)

      // Neither call may get as far as a download or ffmpeg.
      const failure = args => {
        try {
          return runCrunes(tmp, ['-p', 'run', 'media', ...args])
        } catch (err) {
          return `${err.stdout}${err.stderr}`
        }
      }
      fs.writeFileSync(path.join(tmp, 'clip.mp4'), 'x')
      assert.match(failure(['frames', 'clip.mp4', '-o', 'f', '--from', '0', '--to', '1', '--fps', '20']), /at most 10/)
      fs.mkdirSync(path.join(tmp, 'used'))
      fs.writeFileSync(path.join(tmp, 'used', 'meta.json'), JSON.stringify({ source: 'other.mp4' }))
      assert.match(failure(['download', 'clip.mp4', '-o', 'used']), /used already holds other\.mp4/)
      assert.ok(!fs.existsSync(path.join(tmp, 'used', 'source.mp4')))

      fs.mkdirSync(path.join(tmp, 'bundle'), { recursive: true })
      fs.writeFileSync(path.join(tmp, 'bundle', 'timeline.md'), '[00:00.0] hello\n', 'utf8')

      runCrunes(tmp, ['-p', 'run', 'media', 'pack', 'bundle', '-o', 'clip.mcf'])
      assert.ok(fs.existsSync(path.join(tmp, 'clip.mcf')))

      runCrunes(tmp, ['-p', 'run', 'media', 'unpack', 'clip.mcf', '-o', 'restored'])
      assert.equal(fs.readFileSync(path.join(tmp, 'restored', 'timeline.md'), 'utf8'), '[00:00.0] hello\n')
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
