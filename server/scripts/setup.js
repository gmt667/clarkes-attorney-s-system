// Creates .env with a random secret key, once. Never overwrites an existing one. Usage: npm run setup
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const target = path.join(root, ".env");
if (fs.existsSync(target)) console.log(".env already exists, left as it is.");
else {
  const text = fs.readFileSync(path.join(root, ".env.example"), "utf8");
  fs.writeFileSync(target, text.replace("SECRET_KEY=", "SECRET_KEY=" + crypto.randomBytes(48).toString("base64url")).replace("DB_PASSWORD=", "DB_PASSWORD=" + crypto.randomBytes(24).toString("hex")), { mode: 0o600 });
  console.log("Created .env. Put your PostgreSQL user and password in DATABASE_URL.");
}
