const config = require('../knexfile.cjs').development
const prefix = process.env.QUEUE_NAME
if (!/^relay_test_\d+_\d+$/.test(prefix)) throw Error('Invalid test namespace')
config.wrapIdentifier = (id, wrap) =>
  wrap(
    ['notifications', 'delivery_attempts', 'providers'].includes(id)
      ? prefix + id
      : id,
  )
