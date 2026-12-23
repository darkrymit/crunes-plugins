import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  EXTENSION_ROOTS,
  PLACES,
  claudeToolLabel,
  formatTable,
  leftPercent,
  parseAgy,
  parseClaude,
  parseClaudeReset,
  parseCodex,
  pickNewest,
  pacePercent,
  windowLabel,
} from '../src/usage.js'

const NOW = Date.UTC(2026, 11, 19, 12, 0) // Dec 19 2026, 12:00 UTC

describe('pickNewest (pure unit)', () => {
  const codex = version => `~/.vscode/extensions/openai.chatgpt-${version}-win32-x64/bin/windows-x86_64/codex.exe`

  it('takes the newest extension across editors, comparing version parts as numbers', () => {
    const newest = '~/.cursor/extensions/openai.chatgpt-26.1215.41732-darwin-arm64/bin/macos-aarch64/codex'
    assert.equal(pickNewest([codex('9.1215.1'), newest, codex('26.1110.99999')], 'codex'), newest)
  })

  it('ignores the helper programs beside the tool', () => {
    assert.equal(pickNewest([codex('26.1.1').replace('codex.exe', 'codex-command-runner.exe')], 'codex'), null)
  })

  it('reads a folder name without a platform, and Windows separators', () => {
    const path = 'anthropic.claude-code-2.1.353\\resources\\native-binary\\claude.exe'
    assert.equal(pickNewest([path], 'claude'), path)
  })
})

describe('parseAgy (pure unit)', () => {
  const answer = buckets => JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets }] } } })

  it('reads the fraction left and the reset time', () => {
    const [row] = parseAgy(answer([{ window: 'weekly', remaining_fraction: 0.25, reset_time: '2026-12-19T21:55:58Z' }]))
    assert.deepEqual(row, { limit: 'weekly (Gemini Models)', left: 25, resetsAt: Date.UTC(2026, 11, 19, 21, 55, 58), windowMs: 604800000 })
  })

  it('keeps a full limit that has no reset time, and an absent value as null', () => {
    assert.deepEqual(parseAgy(answer([{ window: '5h', remaining_fraction: 1 }, { window: 'weekly' }])), [
      { limit: '5-hour (Gemini Models)', left: 100, resetsAt: null, windowMs: 18000000 },
      { limit: 'weekly (Gemini Models)', left: null, resetsAt: null, windowMs: 604800000 },
    ])
  })

  it('throws a plain reason when there is no usage', () => {
    assert.throws(() => parseAgy('Please sign in'), /no usage in answer/)
    assert.throws(() => parseAgy('{"status":"ERROR"}'), /no usage in answer/)
  })
})

describe('used to left conversion (pure unit)', () => {
  it('turns percent used into percent left', () => {
    assert.equal(leftPercent(0), 100)
    assert.equal(leftPercent(95), 5)
    assert.equal(leftPercent(26), 74)
  })

  it('returns null for absent or non-numeric values', () => {
    assert.equal(leftPercent(undefined), null)
    assert.equal(leftPercent(null), null)
    assert.equal(leftPercent(Number.NaN), null)
  })

  it('labels windows by length', () => {
    assert.equal(windowLabel(300), '5-hour')
    assert.equal(windowLabel(10080), 'weekly')
    assert.equal(windowLabel(43200), '30-day')
    assert.equal(windowLabel(undefined), 'limit')
  })
})

describe('parseCodex (pure unit)', () => {
  const normal = {
    id: 2,
    result: {
      rateLimits: {
        limitId: 'codex',
        primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1800306010 },
        secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1800906010 },
        credits: { hasCredits: false },
        planType: 'plus',
      },
    },
  }

  it('reads a normal answer with two windows, converting used to left and seconds to ms', () => {
    assert.deepEqual(parseCodex(normal), [
      { limit: '5-hour', left: 60, resetsAt: 1800306010000, windowMs: 18000000 },
      { limit: 'weekly', left: 88, resetsAt: 1800906010000, windowMs: 604800000 },
    ])
  })

  it('tolerates a missing window (secondary null) without an error', () => {
    const reply = {
      id: 2,
      result: { rateLimits: { primary: { usedPercent: 0, windowDurationMins: 43200, resetsAt: 1800306010 }, secondary: null } },
    }
    assert.deepEqual(parseCodex(reply), [{ limit: '30-day', left: 100, resetsAt: 1800306010000, windowMs: 2592000000 }])
  })

  it('shows absent values as null, never as a made-up number', () => {
    const reply = { id: 2, result: { rateLimits: { primary: { windowDurationMins: 300 } } } }
    assert.deepEqual(parseCodex(reply), [{ limit: '5-hour', left: null, resetsAt: null, windowMs: 18000000 }])
  })

  it('throws the plain reason for an error answer', () => {
    const reply = { id: 2, error: { code: -32000, message: 'not logged in' } }
    assert.throws(() => parseCodex(reply), /codex error: not logged in/)
  })

  it('throws when no rate limits are present', () => {
    assert.throws(() => parseCodex({ id: 2, result: {} }), /no rate limits in answer/)
    assert.throws(() => parseCodex({ id: 2, result: { rateLimits: { primary: null, secondary: null } } }), /no limit windows/)
  })
})

describe('parseClaude (pure unit)', () => {
  const sample = [
    'You are currently using your subscription to power your Claude Code usage',
    '',
    'Current session: 95% used · resets Dec 20, 12:40am (Europe/Kyiv)',
    'Current week (all models): 26% used · resets Dec 25, 5am (Europe/Kyiv)',
    '',
    "What's contributing to your usage?",
  ].join('\n')

  it('reads both limits, converting used to left and the zone clock to an instant', () => {
    const entries = parseClaude(sample, NOW)
    assert.deepEqual(entries.map(e => [e.limit, e.left]), [
      ['5-hour (session)', 5],
      ['weekly (all models)', 74],
    ])
    // Europe/Kyiv is UTC+2 in December: Dec 20 00:40 local = Dec 19 22:40 UTC.
    assert.equal(entries[0].resetsAt, Date.UTC(2026, 11, 19, 22, 40))
    assert.equal(entries[1].resetsAt, Date.UTC(2026, 11, 25, 3, 0))
  })

  it('tolerates a missing window', () => {
    const entries = parseClaude('Current session: 10% used · resets Dec 20, 12:40am (Europe/Kyiv)', NOW)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].left, 90)
  })

  it('keeps a limit printed without a reset time', () => {
    assert.deepEqual(parseClaude('Current session: 0% used', NOW), [{ limit: '5-hour (session)', left: 100, resetsAt: null, windowMs: 18000000 }])
  })

  it('throws when no plan limits are printed', () => {
    assert.throws(() => parseClaude('Usage is not available for this login', NOW), /no plan limits in answer/)
  })
})

describe('parseClaudeReset (pure unit)', () => {
  it('returns null for an unknown zone or a malformed string', () => {
    assert.equal(parseClaudeReset('Dec 20, 12:40am (Not/AZone)', NOW), null)
    assert.equal(parseClaudeReset('tomorrow-ish', NOW), null)
  })

  it('picks the year nearest to now when the text has no year', () => {
    // Jan 2 is nearest to Dec 19 2026 when read as Jan 2 2027.
    assert.equal(parseClaudeReset('Jan 2, 9am (UTC)', NOW), Date.UTC(2027, 0, 2, 9, 0))
  })
})

describe('pacePercent (pure unit)', () => {
  const WEEK = 7 * 24 * 3600 * 1000

  it('is the share of the window already passed', () => {
    assert.equal(Math.round(pacePercent(WEEK, NOW + WEEK * 0.9, NOW)), 10)
    assert.equal(Math.round(pacePercent(WEEK, NOW + WEEK * 0.5, NOW)), 50)
  })

  it('stays within 0 and 100, and is null when the window or reset is unknown', () => {
    assert.equal(pacePercent(WEEK, NOW - 1000, NOW), 100)
    assert.equal(pacePercent(WEEK, NOW + WEEK * 2, NOW), 0)
    assert.equal(pacePercent(null, NOW + 1000, NOW), null)
    assert.equal(pacePercent(WEEK, null, NOW), null)
  })
})

describe('formatTable (pure unit)', () => {
  const WEEK = 7 * 24 * 3600 * 1000

  it('shows Spent, Pace and Left, and marks a spend over pace by more than 10 points', () => {
    const table = formatTable([
      { tool: 'claude', limit: 'weekly', left: 60, resetsAt: NOW + WEEK * 0.8, windowMs: WEEK },
      { tool: 'codex', limit: 'weekly', left: 80, resetsAt: NOW + WEEK * 0.55, windowMs: WEEK },
      { tool: 'agy', limit: 'weekly', left: 80, resetsAt: NOW + WEEK * 0.8, windowMs: WEEK },
    ], NOW).split('\n')
    assert.deepEqual(rowsCells(table[2]).slice(2, 5), ['40%', '20% ⚠', '60%'])
    assert.equal(rowsCells(table[3])[3], '45%')
    assert.equal(rowsCells(table[4])[3], '20%') // exactly on pace: no marker
  })

  it('shows no pace and no marker until 10% of the window has passed', () => {
    const [, , fresh] = formatTable([{ tool: 'agy', limit: 'weekly', left: 50, resetsAt: NOW + WEEK * 0.95, windowMs: WEEK }], NOW).split('\n')
    assert.deepEqual(rowsCells(fresh).slice(2, 5), ['50%', '-', '50%'])
  })

  it('shows a dash for an absent reset and the note in the reset column', () => {
    const table = formatTable([
      { tool: 'codex', limit: '5-hour', left: 60, resetsAt: null },
      { tool: 'claude', limit: '-', left: null, resetsAt: null, note: 'claude failed | exit 1' },
    ], NOW)
    const rows = table.split('\n')
    assert.equal(rows[2], '| codex | 5-hour | 40% | - | 60% | - |')
    assert.equal(rows[3], '| claude | - | unknown | - | unknown | claude failed / exit 1 |')
  })
})

function rowsCells(line) {
  return line.split('|').slice(1, -1).map(c => c.trim())
}

describe('claudeToolLabel (pure unit)', () => {
  it('labels the default folder as claude and named folders with their suffix', () => {
    assert.equal(claudeToolLabel(null), 'claude')
    assert.equal(claudeToolLabel('~/.claude'), 'claude')
    assert.equal(claudeToolLabel('~/.claude-bubuu'), 'claude (bubuu)')
    assert.equal(claudeToolLabel('C:\\Users\\DarkRymit\\.claude-work\\'), 'claude (work)')
    assert.equal(claudeToolLabel('/opt/custom-claude'), 'claude (custom-claude)')
  })
})

it('every searched place has its grants in plugin.json', () => {
  const manifest = JSON.parse(readFileSync(new URL('../.crunes-plugin/plugin.json', import.meta.url), 'utf8'))
  const { allow } = manifest.runes.usage.run.permissions
  assert.ok(allow.includes('fs.glob:~/.::.claude*'))
  assert.ok(allow.includes('env.read:process::CLAUDE_CONFIG_DIR'))
  for (const { files, extension } of Object.values(PLACES)) {
    const programs = [...files, ...(extension ? EXTENSION_ROOTS.map(root => `${root}/${extension}`) : [])]
    for (const program of programs) assert.ok(allow.some(g => g.startsWith(`shell.run:${program} `)), program)
    for (const file of files) assert.ok(allow.includes(`fs.read:${file}`), file)
  }
})
