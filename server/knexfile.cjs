require('dotenv').config({ quiet: true })
const env = process.env
const host = env.DB_HOST || '127.0.0.1'
module.exports = {
  development: {
    client: 'mysql2',
    connection: {
      host,
      port: Number(env.DB_PORT || 3306),
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      timezone: 'Z',
      allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(host),
      ...(env.DB_PUBLIC_KEY
        ? {
            serverPublicKey: require('fs').readFileSync(
              env.DB_PUBLIC_KEY,
              'utf8',
            ),
          }
        : {}),
    },
    pool: {
      min: 0,
      max: 10,
      afterCreate(conn, done) {
        conn.query("SET time_zone = '+00:00'", (err) => done(err, conn))
      },
    },
  },
}
