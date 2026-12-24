import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import host, { plain } from '../extension/host.js'
import sandbox from '../extension/sandbox.js'

const manifest = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../.crunes-plugin/plugin.json'), 'utf8'))

/** Both drivers, faked: they note what they are asked and answer with `rows`. */
function setup(rows = [{ id: 1 }]) {
  const asked = []
  class Client extends EventEmitter {
    constructor(options) { super(); asked.push(options.connectionString) }
    async connect() {}
    async query(sql, params) { asked.push([sql, params]); if (sql === 'BROKEN') throw new Error('broken'); return { rows, rowCount: rows.length } }
    async end() { asked.push('end') }
  }
  const createConnection = async address => {
    asked.push(address)
    return Object.assign(new EventEmitter(), {
      execute: async (sql, params) => { asked.push([sql, params]); return [sql.startsWith('SELECT') ? rows : { affectedRows: 3 }] },
      end: async () => { asked.push('end') },
    })
  }
  const loaded = []
  const packages = { pg: { default: { Client } }, 'mysql2/promise': { default: { createConnection } } }
  const { connect } = host({ handle: methods => methods, import: async name => { loaded.push(name); return packages[name] } })
  return { asked, loaded, permission: connect.permission, db: sandbox({ connect: connect.run }) }
}

describe('permission', () => {
  const { permission } = setup()
  it('names protocol, host, port and database, never user or password', () => {
    assert.equal(permission('postgres://me:hidden@db.example:6000/shop'), 'db.connect:postgres:db.example:6000/shop')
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
    const { db, loaded } = setup()
    await db.connect('mysql://localhost/shop')
    assert.deepEqual(loaded, ['mysql2/promise'])
  })
  it('reads and changes data in PostgreSQL', async () => {
    const { db, asked } = setup()
    const client = await db.connect('postgres://localhost/shop')
    assert.deepEqual(await client.query('SELECT $1', [5]), [{ id: 1 }])
    assert.deepEqual(await client.get('SELECT 1'), { id: 1 })
    assert.deepEqual(await client.exec('UPDATE t'), { changes: 1 })
    await client.close()
    assert.deepEqual(asked, ['postgres://localhost/shop', ['SELECT $1', [5]], ['SELECT 1', []], ['UPDATE t', []], 'end'])
  })
  it('reads and changes data in MySQL', async () => {
    const { db } = setup([])
    const client = await db.connect('mysql2://localhost/shop')
    assert.equal(await client.get('SELECT 1'), null)
    assert.deepEqual(await client.exec('UPDATE t'), { changes: 3 })
  })
})

describe('transaction', () => {
  const statements = asked => asked.slice(1).map(([sql]) => sql)
  it('commits, and returns what the function returned', async () => {
    const { db, asked } = setup()
    const client = await db.connect('postgres://localhost/shop')
    assert.equal(await client.transaction(async tx => { await tx.exec('ONE'); return 'done' }), 'done')
    assert.deepEqual(statements(asked), ['BEGIN', 'ONE', 'COMMIT'])
  })
  it('rolls back when the function throws', async () => {
    const { db, asked } = setup()
    const client = await db.connect('postgres://localhost/shop')
    await assert.rejects(client.transaction(async tx => { await tx.exec('BROKEN') }), /broken/)
    assert.deepEqual(statements(asked), ['BEGIN', 'BROKEN', 'ROLLBACK'])
  })
  it('needs a function', async () => {
    const client = await setup().db.connect('postgres://localhost/shop')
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

describe('plugin.json', () => {
  it('names the functions there are, and pins the drivers', () => {
    assert.deepEqual(Object.keys(manifest.extension.functions), Object.keys(sandbox({})))
    for (const version of Object.values(manifest.dependencies)) assert.match(version, /^\d+\.\d+\.\d+$/)
  })
})
