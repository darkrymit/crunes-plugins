/**
 * PostgreSQL and MySQL databases.
 *
 * Permissions, without user and password; `*` matches anything:
 * - `db.connect:<protocol>:<host>:<port>/<database>`, such as `db.connect:postgres:localhost:5432/shop`
 * - `db.read:<protocol>:<host>:<port>/<database>` for a connection that only reads
 */
export const db: {
  /**
   * Open a database. Requires `db.connect:<protocol>:<host>:<port>/<database>` permission.
   * @param address such as "postgres://user:password@localhost:5432/shop" or "mysql://…"
   */
  connect(address: string): Promise<Client>

  /**
   * Open a database for reading only. Requires `db.read:<protocol>:<host>:<port>/<database>`
   * permission. The database itself refuses every change to its data and structure: each query runs
   * alone, in a read-only transaction. It does not hold back functions that act
   * outside the data, such as `pg_terminate_backend`; the rights of the database user do that.
   */
  connect(address: string, options: { readOnly: true }): Promise<Reader>
}

export interface Reader {
  /** All rows. Placeholders are $1, $2 in PostgreSQL and ? in MySQL. */
  query(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>
  /** The first row, or null. */
  get(sql: string, params?: unknown[]): Promise<Record<string, unknown> | null>
  /** crunes also does this when the rune ends. */
  close(): Promise<void>
}

export interface Client extends Reader {
  /** Change data. `changes` is the number of rows affected. */
  exec(sql: string, params?: unknown[]): Promise<{ changes: number | null }>
  /** Commits what the function did, or rolls it all back when it throws. Returns what the function returned. */
  transaction<T>(fn: (client: Client) => Promise<T>): Promise<T>
}
