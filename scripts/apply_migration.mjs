// Застосувати SQL-міграцію до бази через session pooler (db push у проєкті не використовується).
//   node scripts/apply_migration.mjs supabase/migrations/<файл>.sql            — пробний прогін: виконує і ВІДКОЧУЄ
//   node scripts/apply_migration.mjs supabase/migrations/<файл>.sql --commit   — виконує і зберігає
// Кілька файлів можна передати підряд — підуть однією транзакцією.
import fs from "node:fs";
import pg from "pg";

const args = process.argv.slice(2);
const commit = args.includes("--commit");
const files = args.filter((a) => !a.startsWith("--"));
if (!files.length) { console.error("Вкажіть файл міграції."); process.exit(1); }

const env = {};
for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const m = env.SUPABASE_DB_URL_SP.match(/^postgres(?:ql)?:\/\/([^:]+):(.*)@([^:/]+):(\d+)\/(\w+)/);
const password = env.SUPABASE_DB_PASSWORD || m[2].replace(/^\[|\]$/g, "");
const c = new pg.Client({ host: m[3], port: +m[4], database: m[5], user: m[1], password, ssl: { rejectUnauthorized: false } });
await c.connect();
try {
  await c.query("begin");
  for (const f of files) {
    await c.query(fs.readFileSync(f, "utf8"));
    console.log("виконано:", f);
  }
  await c.query(commit ? "commit" : "rollback");
  console.log(commit ? "✅ Збережено в базі" : "ℹ️ Пробний прогін пройшов без помилок — зміни відкочено. Щоб зберегти, додайте --commit");
} catch (e) {
  await c.query("rollback").catch(() => {});
  console.error("ПОМИЛКА (нічого не змінено):", e.message);
  process.exitCode = 1;
} finally { await c.end(); }
