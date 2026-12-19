import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { estimateTokens } from '../src/estimate.js'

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
