// The half that runs in the sandbox: a transaction calls a function of the rune, which cannot leave it.
export default ({ connect }) => ({
  async connect(address) {
    const client = await connect(address)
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
})
