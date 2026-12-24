import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadViewCode, parseDot, parseTlcOutput, renderStatechart } from '../src/tla.js'

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
const localCrunesCli = path.resolve(srcDir, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args, env) {
  const cli = fs.existsSync(localCrunesCli) ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  return execFileSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' })
}

/** Puts a stand-in for an external program first on the PATH; the .cmd is only for where.exe to find. */
function fakeProgram(dir, name, script) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, `${name}.cmd`), '@echo off\r\n')
}

function withPath(dir, extra = {}) {
  const key = Object.keys(process.env).find(k => k.toLowerCase() === 'path') || 'PATH'
  return { ...process.env, [key]: `${dir}${path.delimiter}${process.env[key] || ''}`, ...extra }
}

test('parseTlcOutput reports pass and state stats on clean TLC run', () => {
  const out = `
Model checking completed. No error has been found.
42 states generated, 15 distinct states found, 0 states left on queue.
Finished in 00s at (2026-11-24 22:00:00)
`
  const res = parseTlcOutput(out)
  assert.equal(res.status, 'pass')
  assert.equal(res.violation, null)
  assert.deepEqual(res.stats, { generated: 42, distinct: 15, left: 0 })
  assert.equal(res.mermaid, null)
})

test('parseTlcOutput extracts invariant violation trace and builds Mermaid stateDiagram', () => {
  const out = `
Error: Invariant NeverDoubleCharge is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\\ charges = 0
/\\ inflight = FALSE

State 2: <SendPay line 12, col 1 to line 14, col 20 of module Checkout>
/\\ charges = 0
/\\ inflight = TRUE

State 3: <RetryTimeout line 16, col 1 to line 18, col 25 of module Checkout>
/\\ charges = 2
/\\ inflight = FALSE

19 states generated, 11 distinct states found, 0 states left on queue.
`
  const res = parseTlcOutput(out)
  assert.equal(res.status, 'violated')
  assert.equal(res.violation, 'Invariant NeverDoubleCharge violated')
  assert.equal(res.trace.length, 3)
  assert.equal(res.trace[1].action, 'SendPay')
  assert.match(res.mermaid, /^stateDiagram-v2/)
  assert.match(res.mermaid, /S1 --> S2: SendPay/)
  assert.match(res.mermaid, /S2 --> S3: RetryTimeout/)
  assert.match(res.mermaid, /S3 --> \[\*\]: Invariant NeverDoubleCharge violated/)
})

test('parseTlcOutput detects deadlock', () => {
  const out = `
Error: Deadlock reached.
State 1: <Initial predicate>
/\\ phase = "stuck"
`
  const res = parseTlcOutput(out)
  assert.equal(res.status, 'violated')
  assert.equal(res.violation, 'Deadlock reached')
  assert.equal(res.trace.length, 1)
})

// The outputs below are cut from real runs of TLC 1.8.0 with `-dump dot,actionlabels`.
test('parseDot keeps states that hold records, sequences and wrapped or quoted text', () => {
  const dot = parseDot(String.raw`strict digraph DiskGraph {
node [shape=box,style=rounded]
nodesep=0.35;
subgraph cluster_graph {
color="white";
819 [label="/\\ st = <<>>\n/\\ q = [n |-> 0, tag |-> \"a;b=c\"]",style = filled]
819 -> -339 [label="Next",color="black",fontcolor="black"];
-339 [label="/\\ st = <<0>>\n/\\ q = [ n |-> 1,\n  tag |-> \"a]b\" ]",tooltip="/\\ st = <<0>>\n/\\ q = [n |-> 1]"];
{rank = same; 819;}
}
}`)
  assert.deepEqual([...dot.nodes.values()].map(n => n.vars), [
    { st: [], q: { n: 0, tag: 'a;b=c' } },
    { st: [0], q: { n: 1, tag: 'a]b' } },
  ])
  assert.deepEqual(dot.edges, [{ from: '819', to: '-339', action: 'Next' }])

  const trace = parseTlcOutput(`Error: Invariant Inv is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\\ st = <<>>
/\\ q = [n |-> 0, tag |-> "a;b=c"]

State 2: <Next line 5, col 9 to line 5, col 74 of module Rec>
/\\ st = <<0>>
/\\ q = [ n |-> 1,
  tag |-> "a]b" ]

2 states generated, 2 distinct states found, 0 states left on queue.`)
  const chart = renderStatechart({ dot, tlcResult: trace })
  assert.match(chart, /\[\*\] --> S1/)
  assert.match(chart, /S1 --> S2: Next/)
  assert.match(chart, /class S2 breaks/)
})

test('an unnamed step draws no empty label', () => {
  const dot = parseDot('1 [label="x = 0",style = filled]\n1 -> 2 [label="",color="black"];\n2 [label="x = 1"];')
  assert.match(renderStatechart({ dot }), /S1 --> S2$/m)
})

test('parseTlcOutput names every kind of violation', () => {
  const violation = text => {
    const { status, violation } = parseTlcOutput(text)
    return [status, violation]
  }
  assert.deepEqual(violation('Error: Action property Act is violated.'), ['violated', 'Action property Act violated'])
  assert.deepEqual(violation('Error: Temporal property Live was violated.'), ['violated', 'Temporal property Live violated'])
  assert.deepEqual(violation('Error: Temporal properties were violated.'), ['violated', 'Temporal property violated'])

  const initial = parseTlcOutput('Error: Invariant Inv is violated by the initial state:\nx = 0\n\nFinished in 01s at (2026-12-23 11:50:21)')
  assert.equal(initial.violation, 'Invariant Inv violated')
  assert.deepEqual(initial.trace, [{ step: 1, action: 'Initial predicate', state: 'x = 0' }])
})

test('parseTlcOutput keeps the loop of a liveness counterexample out of the last state', () => {
  const lasso = parseTlcOutput(`Error: Temporal property Live was violated.

Error: The following behavior constitutes a counter-example:

State 1: <Initial predicate>
/\\ x = 0
/\\ y = 0

State 2: <Next line 5, col 9 to line 5, col 34 of module Lasso>
/\\ x = 1
/\\ y = 0

Back to state 1: <Next line 5, col 9 to line 5, col 34 of module Lasso>

4 states generated, 3 distinct states found, 0 states left on queue.`)
  assert.equal(lasso.trace[1].state, 'x = 1; y = 0')
})

test('parseDot + renderStatechart collapses states via --view and marks breaks', () => {
  const dotText = `
digraph DiskGraph {
  1 [label="/\\ phase = \\"idle\\"\\n/\\ charges = 0", style=filled];
  2 [label="/\\ phase = \\"paying\\"\\n/\\ charges = 0"];
  3 [label="/\\ phase = \\"done\\"\\n/\\ charges = 2"];
  1 -> 2 [label="ClickPay"];
  2 -> 3 [label="DoubleSettle"];
}
`
  const dot = parseDot(dotText)
  assert.equal(dot.nodes.size, 3)
  assert.equal(dot.edges.length, 2)

  const view = loadViewCode(`
    export const title = "Checkout flow"
    export const colors = { ok: "fill:#dcfce7,stroke:#16a34a" }
    export const state = (v) => v.phase === "done" ? "Done" : v.phase === "paying" ? "Paying" : "Idle"
    export const step = (action) => action === "ClickPay" ? "customer clicks pay" : "payment settles twice"
    export const group = (v) => v.phase === "idle" ? "ok" : null
  `)

  const tlcResult = {
    status: 'violated',
    violation: 'Invariant NeverDoubleCharge violated',
    trace: [{ step: 3, action: 'DoubleSettle', state: 'phase = "done"; charges = 2' }],
  }

  const chart = renderStatechart({ dot, tlcResult, view })
  assert.match(chart, /title: Checkout flow/)
  assert.match(chart, /S1: Idle/)
  assert.match(chart, /S1 --> S2: customer clicks pay/)
  assert.match(chart, /S2 --> S3: payment settles twice/)
  assert.match(chart, /class S1 ok/)
  assert.match(chart, /class S3 breaks/)
})

test('installs and runs TLC with only the grants crunes.json declares', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-tla-test-'))
  try {
    const bin = path.join(tmp, 'bin')
    const work = path.join(tmp, 'work')
    fs.cpSync(srcDir, path.join(work, '.crunes', 'runes', 'tla'), { recursive: true })
    const { permissions } = JSON.parse(fs.readFileSync(path.resolve(srcDir, '../crunes.json'), 'utf8')).runes.tla.run
    fs.writeFileSync(path.join(work, '.crunes', 'config.json'), JSON.stringify({
      format: '1',
      runes: { tla: { run: { command: '.crunes/runes/tla/index.rune.js', permissions } } },
    }))
    fs.writeFileSync(path.join(work, 'Spec.tla'), '---- MODULE Spec ----\n====\n')
    fs.writeFileSync(path.join(work, 'Spec.cfg'), 'INIT Init\n')
    fakeProgram(bin, 'curl', 'for a; do [ "$p" = -o ] && echo jar > "$a"; p="$a"; done')
    fakeProgram(bin, 'java', 'echo "Error: Invariant Inv is violated by the initial state:"; echo "x = 0"')
    const env = withPath(bin, { HOME: tmp, USERPROFILE: tmp })

    assert.match(runCrunes(work, ['-p', 'run', 'tla', 'install'], env), /Installed .*tla2tools\.jar/)
    assert.match(runCrunes(work, ['-p', 'run', 'tla', 'doctor'], env), /^java +ok$[\s\S]*^tlc +jar/m)
    assert.match(runCrunes(work, ['-p', 'run', 'tla', 'check', 'Spec.tla', '--config', 'Spec.cfg'], env), /Violation: Invariant Inv violated/)

    // A dump of many states is bigger than the sandbox, and a chart of them says nothing.
    fakeProgram(bin, 'java', [
      'head -c 11000000 /dev/zero > Spec.tla.statechart.dot',
      'echo "Model checking completed. No error has been found."',
      'echo "60000 states generated, 20000 distinct states found, 0 states left on queue."',
    ].join('\n'))
    const large = runCrunes(work, ['-p', 'run', 'tla', 'check', 'Spec.tla'], env)
    assert.match(large, /Status: PASS/)
    assert.match(large, /20000 distinct/)
    assert.match(large, /No chart: /)
    fakeProgram(bin, 'java', 'echo "Error: Invariant Inv is violated by the initial state:"; echo "x = 0"')

    fs.mkdirSync(path.join(work, 'sub'))
    fs.copyFileSync(path.join(work, 'Spec.tla'), path.join(tmp, 'Home.tla'))
    assert.match(runCrunes(work, ['-p', 'run', 'tla', 'check', 'sub/../Spec.tla', '--config', './sub/../Spec.cfg'], env), /Violation: /)
    assert.match(runCrunes(work, ['-p', 'run', 'tla', 'check', '~/Home.tla'], env), /Violation: /)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
  }
})
