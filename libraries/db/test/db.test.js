import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { registerHooks } from 'node:module'
import native, { plain } from '../native/index.js'
import manifest from '../crunes.json' with { type: 'json' }

// The library's own code, with its native half called directly instead of through crunes.
registerHooks({
  resolve: (specifier, context, next) => specifier === '@native' ? { url: 'test:native', shortCircuit: true } : next(specifier, context),
  load: (url, context, next) => url === 'test:native' ? { format: 'module', shortCircuit: true, source: 'export default globalThis.testNative' } : next(url, context),
})
globalThis.testNative = { connect: address => half.connect.run(address), read: address => half.read.run(address) }
let half
const { db } = await import('../src/index.js')

/** Both drivers, faked: they note what they are asked and answer with `rows`. */
function setup(rows = [{ id: 1 }]) {
  const asked = []
  class Client extends EventEmitter {
    constructor(options) { super(); asked.push(options.connectionString) }
    async connect() {}
    async query(query, params) {
      const { text: sql = query, values = params, queryMode } = query
      asked.push([sql, values, ...(queryMode ? [queryMode] : [])])
      if (sql === 'BROKEN') throw new Error('broken'); return { rows, rowCount: rows.length } }
    async end() { asked.push('end') }
  }
  const createConnection = async address => {
    asked.push(address)
    return Object.assign(new EventEmitter(), {
      query: async sql => { asked.push(sql) },
      execute: async (sql, params) => { asked.push([sql, params]); return [sql.startsWith('SELECT') ? rows : { affectedRows: 3 }] },
      end: async () => { asked.push('end') },
    })
  }
  const loaded = []
  const packages = { pg: { default: { Client } }, 'mysql2/promise': { default: { createConnection } } }
  half = native({ handle: methods => methods, import: async name => { loaded.push(name); return packages[name] } })
  return { asked, loaded, half }
}

describe('permission', () => {
  const { connect: { permission }, read } = setup().half
  it('names protocol, host, port and database, never user or password', () => {
    assert.equal(permission('postgres://me:hidden@db.example:6000/shop'), 'db.connect:postgres:db.example:6000/shop')
  })
  it('is another one for reading only', () => {
    assert.equal(read.permission('postgres://me:hidden@localhost/shop'), 'db.read:postgres:localhost:5432/shop')
  })
  it('fills in the usual port and a database name', () => {
    assert.equal(permission('postgresql://localhost'), 'db.connect:postgresql:localhost:5432/default')
    assert.equal(permission('mysql://localhost/shop?ssl=true'), 'db.connect:mysql:localhost:3306/shop')
  })
  it('refuses another kind of database, and what is no address, without repeating it', () => {
    assert.throws(() => permission('mongodb://me:hidden@localhost/x'), { name: 'TypeError', message: 'Unsupported DB protocol: "mongodb"' })
    assert.throws(() => permission('constructor://localhost/x'), /Unsupported/)
    assert.throws(() => permission('hidden'), err => !err.message.includes('hidden'))
  })
})

describe('connect', () => {
  it('loads only the driver it needs', async () => {
    const { loaded } = setup()
    await db.connect('mysql://localhost/shop')
    assert.deepEqual(loaded, ['mysql2/promise'])
  })
  it('reads and changes data in PostgreSQL', async () => {
    const { asked } = setup()
    const client = await db.connect('postgres://localhost/shop')
    assert.deepEqual(await client.query('SELECT $1', [5]), [{ id: 1 }])
    assert.deepEqual(await client.get('SELECT 1'), { id: 1 })
    assert.deepEqual(await client.exec('UPDATE t'), { changes: 1 })
    await client.close()
    assert.deepEqual(asked, ['postgres://localhost/shop', ['SELECT $1', [5]], ['SELECT 1', []], ['UPDATE t', []], 'end'])
  })
  it('reads and changes data in MySQL', async () => {
    setup([])
    const client = await db.connect('mysql2://localhost/shop')
    assert.equal(await client.get('SELECT 1'), null)
    assert.deepEqual(await client.exec('UPDATE t'), { changes: 3 })
  })
})

describe('connect for reading only', () => {
  it('puts each query alone into a read-only transaction, one after the other', async () => {
    const { asked } = setup()
    const client = await db.connect('postgres://localhost/shop', { readOnly: true })
    assert.deepEqual(Object.keys(client).sort(), ['close', 'get', 'query'])
    await Promise.all([client.query('ONE', [1]), client.get('TWO')])
    assert.deepEqual(asked.slice(1).map(([sql, values, mode]) => mode ? [sql, values, mode] : sql), [
      'BEGIN READ ONLY', ['ONE', [1], 'extended'], 'ROLLBACK', 'BEGIN READ ONLY', ['TWO', [], 'extended'], 'ROLLBACK',
    ])
  })
  it('goes on after a query that failed', async () => {
    setup()
    const client = await db.connect('postgres://localhost/shop', { readOnly: true })
    await assert.rejects(client.query('BROKEN'), /broken/)
    assert.deepEqual(await client.query('SELECT 1'), [{ id: 1 }])
  })
  it('does the same in MySQL', async () => {
    const { asked } = setup()
    const client = await db.connect('mysql://localhost/shop', { readOnly: true })
    await client.query('SELECT 1')
    assert.deepEqual(asked.slice(1), ['SET SESSION TRANSACTION READ ONLY', 'START TRANSACTION READ ONLY', ['SELECT 1', []], 'ROLLBACK'])
  })
})

describe('transaction', () => {
  const statements = asked => asked.slice(1).map(([sql]) => sql)
  it('commits, and returns what the function returned', async () => {
    const { asked } = setup()
    const client = await db.connect('postgres://localhost/shop')
    assert.equal(await client.transaction(async tx => { await tx.exec('ONE'); return 'done' }), 'done')
    assert.deepEqual(statements(asked), ['BEGIN', 'ONE', 'COMMIT'])
  })
  it('rolls back when the function throws', async () => {
    const { asked } = setup()
    const client = await db.connect('postgres://localhost/shop')
    await assert.rejects(client.transaction(async tx => { await tx.exec('BROKEN') }), /broken/)
    assert.deepEqual(statements(asked), ['BEGIN', 'BROKEN', 'ROLLBACK'])
  })
  it('needs a function', async () => {
    setup()
    const client = await db.connect('postgres://localhost/shop')
    await assert.rejects(client.transaction('x'), TypeError)
  })
})

describe('values', () => {
  it('turns what a driver makes of its own into plain data, and keeps dates and bytes', () => {
    class Interval { constructor() { this.days = 1 } toPostgres() {} }
    const at = new Date(0), bytes = new Uint8Array([1])
    const row = plain({ iv: new Interval(), at, bytes, list: [new Interval(), null], none: undefined })
    assert.deepEqual(row, { iv: { days: 1 }, at, bytes, list: [{ days: 1 }, null], none: undefined })
    assert.equal(Object.getPrototypeOf(row.iv), Object.prototype)
  })
})

describe('crunes.json', () => {
  it('pins the drivers', () => {
    for (const version of Object.values(manifest.dependencies)) assert.match(version, /^\d+\.\d+\.\d+$/)
  })
})
