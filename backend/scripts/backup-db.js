// Dumps the database from .env to backups/<db>-YYYYMMDD-HHmmss.sql.gz and keeps the newest BACKUP_KEEP files.
// Read-only on the database (mysqldump --single-transaction). The password goes through MYSQL_PWD, never argv.
// Usage: npm run db:backup            (database from .env)
//        NODE_ENV=test npm run db:backup
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { db } = require('../src/config/env');

const dir = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '..', '..', 'backups'));
const keep = Number(process.env.BACKUP_KEEP || 30);
const bin = (name) => (process.env.MYSQL_BIN ? path.join(process.env.MYSQL_BIN, name) : name);

function stamp(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).reduce((a, x) => ({ ...a, [x.type]: x.value }), {});
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`;
}

async function main() {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${db.database}-${stamp()}.sql.gz`);
  const tmp = `${file}.part`;
  const dump = spawn(bin('mysqldump'), [
    `--host=${db.host}`, `--port=${db.port}`, `--user=${db.username}`,
    '--single-transaction', '--routines', '--triggers', '--hex-blob', '--default-character-set=utf8mb4',
    '--databases', db.database,
  ], { env: { ...process.env, MYSQL_PWD: db.password }, stdio: ['ignore', 'pipe', 'pipe'] });

  let stderr = '';
  dump.stderr.on('data', (d) => { stderr += d; });
  const exited = new Promise((resolve, reject) => {
    dump.on('error', reject);
    dump.on('close', resolve);
  });
  await pipeline(dump.stdout, zlib.createGzip(), fs.createWriteStream(tmp));
  const code = await exited;
  if (code !== 0) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`mysqldump exited ${code}: ${stderr.trim()}`);
  }
  // Only a complete dump gets the final name, so a half-written file is never mistaken for a backup
  fs.renameSync(tmp, file);
  const size = fs.statSync(file).size;

  const mine = fs.readdirSync(dir).filter((f) => f.startsWith(`${db.database}-`) && f.endsWith('.sql.gz')).sort();
  const removed = mine.slice(0, Math.max(0, mine.length - keep));
  for (const f of removed) fs.rmSync(path.join(dir, f));
  console.log(`backup ${file} (${(size / 1024).toFixed(1)} KB); kept ${mine.length - removed.length}, removed ${removed.length} older`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
