# คู่มือนำโปรเจกต์ขึ้น server (ใช้ซ้ำได้กับโปรเจกต์ถัดไป)

เขียนจากการขึ้นระบบโรงงานน้ำดื่มจริง 2026-12-13 บน cloud Ubuntu 24.04 (1 core, RAM 2 GB, IP สาธารณะ ไม่มีโดเมน)
Stack: Node + Express (backend เปิดหน้าเว็บที่ build แล้วด้วย) + Vue/Vite + MySQL 8

## ภาพรวม: ใครคุยกับใคร
```
มือถือ / คอม ──HTTPS 443──> Caddy (ใบรับรองฟรี) ──> backend Node :3210 (เฉพาะในเครื่อง) ──> MySQL :3306 (เฉพาะในเครื่อง)
                                                     └─ เปิดไฟล์ frontend/dist ให้ด้วย
```
- ภายนอกเข้าได้แค่ 22 (SSH), 80, 443; พอร์ต 3210 และ 3306 ปิด
- **โค้ดไม่ต้องเปลี่ยน localhost เป็น IP**: frontend เรียก `/api` แบบไม่ระบุเครื่อง (เครื่องเดียวกับหน้าเว็บ) ส่วน `localhost` ใน `vite.config.js` ใช้ตอนพัฒนาเท่านั้น; ค่าที่ต่างกันระหว่างเครื่องอยู่ใน `.env` บน server ทั้งหมด (`CORS_ORIGIN` = ที่อยู่เว็บจริง, `DB_HOST=127.0.0.1` เพราะ MySQL อยู่เครื่องเดียวกัน)

## ก่อนเริ่ม (บนเครื่องพัฒนา)
1. เทสต์ผ่านทั้งหมด, build frontend ผ่าน, ตรวจยอด (integrity) ผ่าน
2. merge เข้า `main` แล้ว push; ตรวจว่า `.env`, ไฟล์รหัสผ่าน, ไฟล์ `.sql` ไม่อยู่ใน git (`git ls-files | grep -iE "\.env$|\.sql"` ต้องว่าง)
3. เตรียมข้อมูลตั้งต้น: สำรองฐานจริง → กู้ลงฐานสำเนา → ล้างข้อมูลทดลองในสำเนา → dump สำเนาเป็นไฟล์ (ไม่แตะฐานจริง)
   (โปรเจกต์นี้: `npm run db:backup`, `restore-db.js --into water_plant_deploy`, `clear-transactions.js --db water_plant_deploy`, `DB_NAME=water_plant_deploy npm run db:backup`)
4. เข้า server ด้วย **SSH key** ไม่ใช้รหัสผ่าน:
   ```powershell
   ssh-keygen -t ed25519 -C "deploy"
   type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@<IP> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ssh root@<IP> "hostname"
   ```

## ขั้นตอนบน server (ตามลำดับ เพราะขั้นหลังใช้ของขั้นก่อน)
| # | ทำอะไร | คำสั่ง | ทำไม |
|---|---|---|---|
| 1 | ดูของที่มี | `node -v; mysql --version; ufw status; ss -ltnp` | รู้ว่าต้องลงอะไรเพิ่ม และพอร์ตไหนเปิดอยู่ |
| 2 | เวลาเครื่อง | `timedatectl set-timezone Asia/Vientiane` | เวลาในเอกสารและชื่อไฟล์สำรอง |
| 3 | firewall | `ufw allow OpenSSH; ufw allow 80/tcp; ufw allow 443/tcp; ufw --force enable` | **อนุญาต SSH ก่อน enable** ไม่งั้นหลุดเอง; เช็ก security group ของ cloud ด้วย |
| 4 | ลง Caddy + PM2 | `apt-get install -y caddy` และ `npm i -g pm2` | Caddy = HTTPS อัตโนมัติ; PM2 = เปิดแอปเองหลังรีสตาร์ต/ล่ม |
| 5 | ฐานข้อมูล + user แยก | `mysql -e "CREATE DATABASE <db> CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER '<u>'@'localhost' IDENTIFIED BY '<สุ่ม>'; GRANT ALL ON <db>.* TO '<u>'@'localhost'; GRANT PROCESS ON *.* TO '<u>'@'localhost';"` | ไม่ใช้ root ของ MySQL; PROCESS ให้ `mysqldump` สำรองได้ |
| 6 | วางโค้ด | `git clone` (repo สาธารณะ หรือมี deploy key) หรือส่ง `git archive main` ขึ้นไปแตกที่ `/opt/<app>` | repo ส่วนตัวที่ server ไม่มีสิทธิ์อ่าน ใช้ archive |
| 7 | `.env` | สร้างบน server, รหัสสุ่มด้วย `openssl rand -hex 24`, `chmod 600` | รหัสอยู่บน server ที่เดียว ไม่ผ่านแชตหรือ git |
| 8 | ติดตั้ง backend | `npm ci --omit=dev` | ใช้ตาม lockfile ไม่เอาเครื่องมือพัฒนา |
| 9 | frontend | build บนเครื่องพัฒนาแล้วส่ง `dist` ขึ้นไป (server เล็ก RAM 2 GB) หรือ `npm ci && npm run build` ถ้า server แรง | |
| 10 | ข้อมูลตั้งต้น | กู้ไฟล์ข้อ "ก่อนเริ่ม 3" → `db:migrate` → `db:seed` → `check:integrity` | migrate ทำให้ schema ล่าสุด |
| 11 | เปิดแอป | `pm2 start src/server.js --name <app> --cwd /opt/<app>/backend; pm2 save; pm2 startup systemd -u root --hp /root` | |
| 12 | HTTPS | `/etc/caddy/Caddyfile`: `<ip-ขีด>.sslip.io { encode gzip; reverse_proxy 127.0.0.1:3210 }` → `systemctl reload caddy` | ไม่มีโดเมนใช้ sslip.io ได้ฟรี มีโดเมนแล้วเปลี่ยนชื่อในไฟล์นี้ + `CORS_ORIGIN` |
| 13 | สำรองรายวัน | crontab `0 21 * * * cd /opt/<app>/backend && /usr/bin/npm run db:backup >> /var/log/<app>-backup.log 2>&1` | ลองรันด้วย PATH แบบ cron หนึ่งครั้ง |
| 14 | ตรวจจากข้างนอก | `curl -I https://<ชื่อ>/` = 200, `http://<IP>` → redirect, พอร์ต 3210/3306 ต่อไม่ได้, เปิดหน้า login บนมือถือ 4G | |
| 15 | ตั้งรหัส admin ใหม่ (เจ้าของทำเอง) | `cd /opt/<app>/backend && USER_PASSWORD='...' npm run user -- reset admin` | รหัสจริงไม่ผ่านคนอื่น |

## อัปเดตเวอร์ชัน (หลังขึ้นแล้ว)
**แบบ git (repo ที่ server อ่านได้)** — แก้และเทสต์บนเครื่องพัฒนาเสมอ ไม่แก้โค้ดบน server
```
# เครื่องพัฒนา: npm test ผ่าน → commit → git push origin main
# server:
cd /opt/<app>/backend && npm run db:backup
cd /opt/<app> && git pull
cd backend && npm ci --omit=dev && npx sequelize-cli db:migrate
cd ../frontend && npm ci && npm run build
pm2 restart <app>
cd ../backend && npm run check:integrity
```
- build frontend บน server: โค้ดมาจาก git ที่เดียว ไม่มี `dist` เก่าหลุดขึ้นไป (ไม่เอา `dist` เข้า git)
- วัดจริงบน 1 core / 2 GB (2026-12-13): `npm ci` 19 วินาที, build 12 วินาที, RAM สูงสุด ~515 MB ไม่ใช้ swap; `node_modules` ของ frontend 216 MB
- บรรทัดไหน error ให้หยุด อย่ารันต่อ; ดูสาเหตุด้วย `pm2 logs <app> --lines 50`
- ถ้าวันหนึ่ง build บน server ไม่พอ RAM: build บนเครื่องพัฒนาแล้ว `scp -r dist root@<IP>:/opt/<app>/frontend/`
**แบบ archive (repo ส่วนตัวที่ server อ่านไม่ได้)**
บนเครื่องพัฒนา: เทสต์ผ่าน → merge `main` → `git archive --format=tar.gz -o app.tar.gz main` → `npm run build` ใน frontend → `tar --force-local -czf dist.tar.gz -C frontend dist` → `scp app.tar.gz dist.tar.gz root@<IP>:/root/`
บน server:
```
cd /opt/<app>/backend && npm run db:backup          # สำรองก่อนทุกครั้ง
tar -xzf /root/app.tar.gz -C /opt/<app>             # ไม่ทับ .env, backups, node_modules
rm -rf /opt/<app>/frontend/dist && tar -xzf /root/dist.tar.gz -C /opt/<app>/frontend
npm ci --omit=dev && npx sequelize-cli db:migrate && npx sequelize-cli db:seed:all
pm2 restart <app> && npm run check:integrity
```
ไฟล์ที่ลบออกจาก repo จะยังค้างบน server (archive แตกทับอย่างเดียว) ถ้าสำคัญให้ลบเอง

## สิ่งที่มักพลาด
- enable firewall ก่อน allow SSH → เข้า server ไม่ได้อีก
- ใส่ `CORS_ORIGIN` ไม่ตรงกับที่อยู่เว็บจริง (ต้องมี `https://` และไม่มี `/` ท้าย)
- ใช้ `http://IP:3210` ตรง ๆ ผ่านเน็ต: รหัสผ่านวิ่งแบบไม่เข้ารหัส
- เก็บไฟล์สำรองไว้แค่บน server: server หาย สำรองหายด้วย ให้คัดลอกออกทุกสัปดาห์ (`scp root@<IP>:/opt/<app>/backups/*.sql.gz .`)
- `tar` บน Git Bash ของ Windows อ่าน `C:` เป็นชื่อเครื่อง: ใช้ `--force-local` หรือ path แบบไม่มีไดรฟ์
