import "dotenv/config";
import knex from "knex";
import fs from "fs";
import path from "path";
const publicKeyPath = path.resolve(__dirname, "../certs/mysql-public-key.pem");

const db = knex({
  client: "mysql2",
  connection: {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    serverPublicKey: fs.readFileSync(publicKeyPath, "utf8"),
  } as never
});

export default db;