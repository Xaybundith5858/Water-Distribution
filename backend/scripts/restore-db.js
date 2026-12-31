// Restores a backup made by backup-db.js into a database you name.
// Usage: node scripts/restore-db.js <file.sql.gz> --into <database>
// Restoring over the database in .env (the live one) also needs --confirm-overwrite <database>.
const fs = require('fs');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const path = require('path');
const { db } = require('../src/config/env');

const bin = (name) => (process.env.MYSQL_BIN ? path.join(process.env.MYSQL_BIN, name) : name);
const arg = (flag) => {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : null;
};

async function main() {
  const file = process.argv[2];
  const into = arg('--into');
  if (!file || !fs.existsSync(file)) throw new Error('give an existing backup file as the first argument');
  if (!into || !/^[A-Za-z0-9_]+$/.test(into)) throw new Error('give --into <database> (letters, digits, _)');
  if (into === db.database && arg('--confirm-overwrite') !== into) {
    throw new Error(`${into} is the database in .env; add --confirm-overwrite ${into} after taking a fresh backup`);
  }
  const auth = [`--host=${db.host}`, `--port=${db.port}`, `--user=${db.username}`, '--default-character-set=utf8mb4'];
  const env = { ...process.env, MYSQL_PWD: db.password };
  const run = (args, input) => new Promise((resolve, reject) => {
    const p = spawn(bin('mysql'), [...auth, ...args], { env, stdio: [input ? 'pipe' : 'ignore', 'inherit', 'pipe'] });
    let stderr = '';
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`mysql exited ${code}: ${stderr.trim()}`))));
    if (input) input(p.stdin).catch(reject);
  });

  await run(['-e', `DROP DATABASE IF EXISTS \`${into}\`; CREATE DATABASE \`${into}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`]);
  // The dump names its own database (USE `water_plant`); rewrite that line so it lands in --into
  const { Transform } = require('stream');
  let head = true;
  const retarget = new Transform({
    transform(chunk, enc, cb) {
      // latin1 keeps every byte as it is: read as utf8, a Lao letter cut in two by the end of a chunk was lost
      let s = chunk.toString('latin1');
      if (head) {
        s = s.replace(/^CREATE DATABASE[^\n]*$/m, '-- (create skipped)').replace(/^USE `[^`]+`;$/m, `USE \`${into}\`;`);
        if (/USE `/.test(s)) head = false;
      }
      cb(null, Buffer.from(s, 'latin1'));
    },
  });
  await run([into], (stdin) => pipeline(fs.createReadStream(file), zlib.createGunzip(), retarget, stdin));
  console.log(`restored ${path.basename(file)} into ${into}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
