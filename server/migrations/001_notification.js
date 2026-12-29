const fs = require('node:fs')
const path = require('node:path')
exports.up = async (knex) => {
  if (
    (await knex.schema.hasTable('notifications')) &&
    !(await knex.schema.hasColumn('notifications', 'revision'))
  ) {
    throw new Error(
      'Legacy schema detected. Use a fresh DB_NAME to preserve old records.',
    )
  }
  const ddl = fs.readFileSync(
    path.resolve(__dirname, '../../schema.sql'),
    'utf8',
  )
  for (const statement of ddl
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean))
    await knex.raw(statement)
}
exports.down = async (knex) => {
  for (const table of ['delivery_attempts', 'notifications', 'providers'])
    await knex.schema.dropTableIfExists(table)
}
exports.config = { transaction: false }
