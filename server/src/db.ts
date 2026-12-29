import knex from 'knex'
const db = knex(require('../knexfile.cjs').development)
export default db
