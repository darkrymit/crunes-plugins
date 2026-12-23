import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { estimateTokens, tokenTable } from '../src/estimate.js'

describe('estimateTokens (pure unit)', () => {
  it('returns zeros for empty content', () => {
    assert.deepEqual(estimateTokens(''), {
      chars: 0,
      words: 0,
      lines: 0,
      openai: 0,
      claude: 0,
    })
  })

  it('estimates prose with ~1.30x Claude/OpenAI ratio', () => {
    const text = 'The quick brown fox jumps over the lazy dog.\nSecond line with some numbers 123456 and symbols #$%^&*.'
    const stats = estimateTokens(text)
    assert.equal(stats.chars, text.length)
    assert.equal(stats.lines, 2)
    assert.equal(stats.words, 18)
    assert.ok(stats.openai > 15)
    assert.ok(stats.claude > stats.openai)
    assert.equal(Math.round(stats.openai * 1.3), stats.claude)
  })
})

describe('tokenTable (pure unit)', () => {
  const stats = { openai: 10, claude: 13, chars: 40, lines: 2 }

  it('has a column for each model asked for, and numbers in it', () => {
    assert.deepEqual(tokenTable([{ target: 'a', ...stats }], stats, 'both').rows, [['a', 10, 13, 40, 2]])
    assert.deepEqual(tokenTable([{ target: 'a', ...stats }], stats, 'claude').columns, ['Target', 'Claude tokens', 'Chars', 'Lines'])
    assert.deepEqual(tokenTable([{ target: 'a', ...stats }], stats, 'openai').rows, [['a', 10, 40, 2]])
  })

  it('adds a total only for several targets', () => {
    const files = [{ target: 'a', ...stats }, { target: 'b', ...stats }]
    assert.deepEqual(tokenTable(files, { openai: 20, claude: 26, chars: 80, lines: 4 }, 'both').rows.at(-1), ['Total (2 files)', 20, 26, 80, 4])
  })
})
