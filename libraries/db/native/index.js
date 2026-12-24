// Runs outside the sandbox, with your full access: it opens the connections.

/** Rows as plain data. Drivers return some values as objects of their own, such as an interval. */
export function plain(value) {
  if (value === null || typeof value !== 'object' || value instanceof Date || value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map(plain)
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]))
}

/**
 * Each driver opens an address and gives back three functions. `run` answers one statement, `begin`
 * starts a read-only transaction. Both take one statement at a time, so a second one behind a
 * semicolon is an error and cannot end that transaction and change something after it.
 */
async function openPostgres(address, load) {
  const { default: pg } = await load('pg')
  const client = new pg.Client({ connectionString: address })
  // A server that hangs up while nothing runs would end crunes; the next query reports it instead.
  client.on('error', () => {})
  await client.connect()
  return {
    run: async (text, values, { alone = false } = {}) => {
      const { rows, rowCount } = await client.query({ text, values, ...(alone && { queryMode: 'extended' }) })
      return { rows, changes: rowCount }
    },
    begin: () => client.query('BEGIN READ ONLY'),
    rollback: () => client.query('ROLLBACK'),
    close: () => client.end(),
  }
}

async function openMySql(address, load) {
  const { default: mysql } = await load('mysql2/promise')
  const client = await mysql.createConnection(address)
  client.on('error', () => {})
  return {
    // execute() prepares the statement, which MySQL allows for a single one only.
    run: async (sql, params) => {
      const [result] = await client.execute(sql, params)
      return { rows: result, changes: result.affectedRows }
    },
    // The transaction holds back changes to rows. TRUNCATE, ALTER and their like end it first and then
    // run, so the session is read-only too: set each time, because a query may have set it back.
    begin: async () => {
      await client.query('SET SESSION TRANSACTION READ ONLY')
      await client.query('START TRANSACTION READ ONLY')
    },
    rollback: () => client.query('ROLLBACK'),
    close: () => client.end(),
  }
}

const KINDS = {
  postgres: { open: openPostgres, port: 5432 },
  postgresql: { open: openPostgres, port: 5432 },
  mysql: { open: openMySql, port: 3306 },
  mysql2: { open: openMySql, port: 3306 },
}

function read(address) {
  const { protocol, hostname, port, pathname } = new URL(address)
  const kind = protocol.slice(0, -1)
  if (!Object.hasOwn(KINDS, kind)) throw new TypeError(`Unsupported DB protocol: "${kind}"`)
  return { kind, place: `${kind}:${hostname}:${port || KINDS[kind].port}/${pathname.slice(1) || 'default'}` }
}

const open = (address, load) => KINDS[read(address).kind].open(address, load)

const reading = run => ({
  query: async (sql, params = []) => plain((await run(sql, params)).rows),
  get: async (sql, params = []) => plain((await run(sql, params)).rows[0] ?? null),
})

/** Runs each statement in a read-only transaction of its own, one after the other. */
function readOnly({ run, begin, rollback }) {
  let last = Promise.resolve()
  return (sql, params) => {
    const result = last.then(async () => {
      await begin()
      try { return await run(sql, params, { alone: true }) } finally { await rollback() }
    })
    last = result.catch(() => {})
    return result
  }
}

// The permissions name the place without user and password, so these never stand in a message or a config.
export default $ => ({
  connect: {
    permission: address => `db.connect:${read(address).place}`,
    run: async address => {
      const { run, close } = await open(address, $.import)
      return $.handle({ ...reading(run), exec: async (sql, params = []) => ({ changes: (await run(sql, params)).changes }), close })
    },
  },
  read: {
    permission: address => `db.read:${read(address).place}`,
    run: async address => {
      const connection = await open(address, $.import)
      return $.handle({ ...reading(readOnly(connection)), close: connection.close })
    },
  },
})
