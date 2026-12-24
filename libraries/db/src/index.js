import native from '@native'

export const db = {
  async connect(address, { readOnly = false } = {}) {
    if (readOnly) return native.read(address)
    const client = await native.connect(address)
    // Here and not in the native half, because it calls a function of the rune, which cannot leave the sandbox.
    client.transaction = async callback => {
      if (typeof callback !== 'function') throw new TypeError('transaction callback must be a function')
      await client.exec('BEGIN')
      try {
        const result = await callback(client)
        await client.exec('COMMIT')
        return result
      } catch (err) {
        await client.exec('ROLLBACK')
        throw err
      }
    }
    return client
  },
}
