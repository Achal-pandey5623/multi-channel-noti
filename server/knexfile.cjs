require(dotenv).config();
const fs=require('fs');
const path=require('path');


const connectionOptions={
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  serverPublicKey:fs.readFileSync(path.resolve(__dirname, '../certs/mysql-public-key.pem'),'utf8')
};
module.exports = {
    development: {
        client: 'mysql2',
        connection: connectionOptions,
        migrations: {
            directory: './migrations',
            extension: 'js',
        }
    }
};
