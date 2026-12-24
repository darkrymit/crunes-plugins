// The half that runs outside the sandbox, with your full access: it opens the connections.

/** Rows as plain data. Drivers return some values as objects of their own, such as an interval. */
export function plain(value) {
  if (value === null || typeof value !== 'object' || value instanceof Date || value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map(plain)
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]))
}

function connection(run, close) {
  return {
    query: async (sql, params = []) => plain((await run(sql, params)).rows),
    get: async (sql, params = []) => plain((await run(sql, params)).rows[0] ?? null),
    exec: async (sql, params = []) => ({ changes: (await run(sql, params)).changes }),
    close,
  }
}

async function openPostgres(address, load) {
  const { default: pg } = await load('pg')
  const client = new pg.Client({ connectionString: address })
  // A server that hangs up while nothing runs would end crunes; the next query reports it instead.
  client.on('error', () => {})
  await client.connect()
  return connection(async (sql, params) => {
    const { rows, rowCount } = await client.query(sql, params)
    return { rows, changes: rowCount }
  }, () => client.end())
}

async function openMySql(address, load) {
  const { default: mysql } = await load('mysql2/promise')
  const client = await mysql.createConnection(address)
  client.on('error', () => {})
  return connection(async (sql, params) => {
    const [result] = await client.execute(sql, params)
    return { rows: result, changes: result.affectedRows }
  }, () => client.end())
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

export default $ => ({
  connect: {
    // Without user and password, so they never stand in a message or a config.
    permission: address => `db.connect:${read(address).place}`,
    run: async address => $.handle(await KINDS[read(address).kind].open(address, $.import)),
  },
})
