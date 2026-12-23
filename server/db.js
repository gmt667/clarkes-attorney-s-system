import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { config } from "./config.js";
import { TIME_ZONE } from "../shared/time.js";

pg.types.setTypeParser(1082, v => v); // DATE stays "YYYY-MM-DD"
pg.types.setTypeParser(20, v => Number(v)); // COUNT(*) as a number

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  options: `-c timezone=${TIME_ZONE}`,
  max: 10,
});

const current = new AsyncLocalStorage();

/** Runs on the open transaction if there is one, otherwise on the pool. */
export const q = (text, params) => (current.getStore() || pool).query(text, params);
export const one = async (text, params) => (await q(text, params)).rows[0];
export const all = async (text, params) => (await q(text, params)).rows;

/** Everything inside fn runs in one transaction, committed only if fn finishes. */
export async function tx(fn) {
  if (current.getStore()) return fn();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await current.run(client, fn);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

/** Collects query parameters: P(value) returns "$n". */
export function params() {
  const values = [];
  const P = v => (values.push(v), `$${values.length}`);
  P.values = values;
  return P;
}

/** Text for ILIKE, with % and _ taken literally. */
export const like = s => `%${String(s).replace(/[\\%_]/g, c => "\\" + c)}%`;

/** Rows for one page of a list, 25 a page by default. */
export async function paged(sql, P, page, size = 25) {
  const total = (await one(`SELECT COUNT(*) AS n FROM (${sql}) x`, P.values)).n;
  const pages = Math.max(1, Math.ceil(total / size));
  const n = Math.min(Math.max(parseInt(page, 10) || 1, 1), pages);
  const rows = await all(`${sql} LIMIT ${size} OFFSET ${(n - 1) * size}`, P.values);
  return { rows, page: n, pages, total };
}

/** Last number used per series and year, so a file or invoice number is never reused. */
export async function nextNumber(prefix, year) {
  const key = `${prefix}/${year}`;
  const row = await one(
    `INSERT INTO counters (key, value) VALUES ($1, 1)
     ON CONFLICT (key) DO UPDATE SET value = counters.value + 1 RETURNING value`, [key]);
  return `${key}/${String(row.value).padStart(4, "0")}`;
}

export async function log(userId, action) {
  await q("INSERT INTO audit_log (user_id, action) VALUES ($1, $2)", [userId ?? null, String(action).slice(0, 240)]);
}
