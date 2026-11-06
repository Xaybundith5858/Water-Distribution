# การติดตั้งใช้งานจริง (Deploy) และการสำรองข้อมูล

เอกสารนี้สำหรับคนติดตั้งระบบบนเครื่องของโรงงาน **การ deploy จริงต้องรอเจ้าของอนุมัติ** และทำตาม checklist ท้ายเอกสารให้ครบ

## 1. รูปแบบการติดตั้ง
- เครื่องเดียว (Windows หรือ Linux) มี MySQL 8 และ Node 24
- process เดียว: backend เปิดทั้ง API (`/api`) และหน้าเว็บที่ build แล้ว ผ่านพอร์ต 3210
- คนในโรงงานเปิดเว็บผ่าน `http://<ip-เครื่อง>:3210` ในวง LAN; ถ้าจะเปิดจากนอกโรงงาน ให้วาง reverse proxy ที่มี HTTPS ข้างหน้า (Caddy หรือ nginx) และไม่เปิดพอร์ต 3210 หรือ 3306 ออกอินเทอร์เน็ตตรง ๆ

## 2. ติดตั้งครั้งแรก
```
git clone <repo> water-plant && cd water-plant
cd backend && npm ci --omit=dev
cd ../frontend && npm ci && npm run build      # ได้ frontend/dist
```
สร้าง `backend/.env` จาก `backend/.env.example`:

| ค่า | ใส่อะไร |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `3210` |
| `DB_*` | บัญชี MySQL ของระบบ แนะนำสร้าง user แยกที่มีสิทธิ์เฉพาะฐาน `water_plant` ไม่ใช้ root |
| `JWT_SECRET` | ข้อความสุ่มอย่างน้อย 32 ตัว (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) ถ้าสั้นหรือยังเป็นค่าตัวอย่าง server จะไม่ยอมเปิด |
| `FRONTEND_DIST` | `../frontend/dist` |
| `CORS_ORIGIN` | ที่อยู่เว็บจริง เช่น `http://192.168.1.10:3210` |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | บัญชี admin แรก ใช้ตอน seed ครั้งเดียว เปลี่ยนรหัสหลังจากนั้นด้วย `npm run user -- reset` |
| `MYSQL_BIN` | โฟลเดอร์ที่มี `mysqldump` ถ้าไม่อยู่ใน PATH เช่น `C:\Program Files\MySQL\MySQL Server 8.0\bin` |
| `BACKUP_DIR`, `BACKUP_KEEP` | ที่เก็บไฟล์สำรอง (ค่าเริ่มต้น `backups/` ที่รากโปรเจกต์) และจำนวนไฟล์ที่เก็บ (30) |

สร้างฐานและข้อมูลระบบ:
```
cd backend
npm run db:create     # ถ้ายังไม่มีฐาน
npm run db:migrate
npm run db:seed       # บทบาท สิทธิ์ หมวดรายจ่าย สินค้า admin; รันซ้ำได้ แต่ละ seeder รันครั้งเดียว
npm start
```

## 3. ให้ระบบเปิดเองหลังเปิดเครื่อง
- **Windows**: ใช้ Task Scheduler สร้างงาน "At startup" รัน `node src/server.js` ใน `backend` (Start in = โฟลเดอร์ backend) เลือก "Run whether user is logged on or not" และ "Restart on failure" ทุก 1 นาที
- **Linux**: systemd unit ที่ `WorkingDirectory=/path/backend`, `ExecStart=/usr/bin/node src/server.js`, `Restart=always`
- ถ้าใช้ PM2: `pm2 start src/server.js --name water-plant --cwd backend && pm2 save` (ต้องติดตั้ง PM2 เพิ่ม)

## 4. สำรองข้อมูล
```
cd backend && npm run db:backup
```
- ได้ไฟล์ `backups/water_plant-YYYYMMDD-HHmmss.sql.gz` (เวลาเวียงจันทน์) อ่านอย่างเดียว ใช้ `--single-transaction` จึงสำรองระหว่างใช้งานได้
- รหัสผ่านฐานส่งผ่าน environment ไม่อยู่ใน command line ไฟล์ที่เขียนไม่ครบจะไม่ถูกเปลี่ยนชื่อเป็น `.sql.gz`
- เก็บไฟล์ล่าสุด `BACKUP_KEEP` ไฟล์ ที่เก่ากว่าลบเอง
- **ตั้งให้รันทุกวัน**: Task Scheduler งาน Daily 21:00 รัน `npm run db:backup` ใน `backend` (Linux: cron `0 21 * * * cd /path/backend && npm run db:backup`)
- **คัดลอกออกนอกเครื่องอย่างน้อยสัปดาห์ละครั้ง** (USB หรือ cloud drive) เครื่องเสียแล้วไฟล์สำรองในเครื่องเดียวกันก็หายด้วย

### กู้คืน
```
# ลองกู้ลงฐานอื่นก่อนเสมอ แล้วเปิดดูหรือตรวจยอด
node scripts/restore-db.js ../backups/<file>.sql.gz --into water_plant_restore
# กู้ทับฐานจริง: หยุด server, สำรองฐานปัจจุบันอีกครั้ง แล้ว
node scripts/restore-db.js ../backups/<file>.sql.gz --into water_plant --confirm-overwrite water_plant
npm run check:integrity
```
สคริปต์จะ DROP แล้วสร้างฐานปลายทางใหม่ จึงไม่ยอมเขียนทับฐานใน `.env` ถ้าไม่ใส่ `--confirm-overwrite`

ทดสอบแล้ว (2026-11-06): สำรอง `water_plant` แล้วกู้ลง `water_plant_test` ได้ 36 ตารางจำนวนแถวตรงกันและ `CHECKSUM TABLE` ตรงทุกตาราง integrity 9 ข้อ 0 ไม่ตรง

## 5. บัญชีผู้ใช้
จัดการบนหน้าจอ: **ตั้งค่า → ผู้ใช้ระบบ** (เฉพาะบัญชี ADMIN) เพิ่มผู้ใช้ เปลี่ยนบทบาท ผูกพนักงาน ปิดบัญชี และตั้งรหัสใหม่ ปิดบัญชีแล้วคนนั้นหลุดจากระบบทันที

สคริปต์บนเครื่อง server ใช้เมื่อเข้าหน้าเว็บไม่ได้ (เช่น ลืมรหัส admin):
```
cd backend
npm run user -- list
USER_PASSWORD='รหัสใหม่' npm run user -- add pop STAFF        # ADMIN | OWNER | OFFICE | STAFF
USER_PASSWORD='รหัสใหม่' npm run user -- reset pop
npm run user -- disable pop                                  # ปิดบัญชีคนที่ออก ไม่ลบ
```
(Windows PowerShell: `$env:USER_PASSWORD='...'; npm run user -- add pop STAFF` แล้ว `Remove-Item env:USER_PASSWORD`)

สิทธิ์ตั้งต้นด้านล่าง ADMIN ปรับได้ที่ **ตั้งค่า → สิทธิ์ของบทบาท** (มีผลทันที)

| บทบาท | ใช้ได้ (ตั้งต้น) |
|---|---|
| ADMIN | ทุกอย่าง |
| OWNER | ทุกอย่าง รวมกำไร ตั้งค่า เงินเดือน หนี้ |
| OFFICE | ทุกอย่างยกเว้น กำไร ตั้งค่า เงินเดือน หนี้ |
| STAFF | ภาพรวม ขาย (บันทึกได้ ให้ส่วนลด/ถังฟรีไม่ได้) ดูรับเงิน ลูกค้า บันทึกการล้าง ดูสต็อก; เห็นเฉพาะเอกสารที่ตัวเองบันทึก |

## 6. อัปเดตเวอร์ชัน
```
npm run db:backup                         # ใน backend
git pull
cd backend && npm ci --omit=dev && npm run db:migrate && npm run db:seed
cd ../frontend && npm ci && npm run build
# รีสตาร์ต server
npm run check:integrity                   # ใน backend
```

## 7. ความปลอดภัยที่ระบบมีและที่ต้องตั้งเพิ่ม
- มีแล้ว: JWT 8 ชั่วโมง, รหัสผ่าน bcrypt, ล็อก 15 นาทีเมื่อรหัสผิด 10 ครั้งต่อชื่อ+IP, header `nosniff` / `SAMEORIGIN` / `Referrer-Policy`, ไม่ส่ง `X-Powered-By`, ปฏิเสธ `JWT_SECRET` อ่อนใน production, audit log ของทุกการเปลี่ยนเงิน
- ต้องตั้งเพิ่มถ้าเปิดออกอินเทอร์เน็ต: HTTPS ที่ reverse proxy, rate limit ที่ proxy, firewall ปิด 3306
- server ฟัง `X-Forwarded-For` เฉพาะจาก proxy บนเครื่องเดียวกัน (`trust proxy = loopback`) ถ้า proxy อยู่เครื่องอื่นต้องแก้ค่านี้ ไม่งั้นการล็อก login จะนับ IP ของ proxy

## 8. Checklist วันเริ่มใช้จริง
ทำตามลำดับ ติ๊กเมื่อเสร็จ

**ก่อนวันแรก**
- [ ] เจ้าของตอบคำถามที่ค้างใน `docs/REQUIREMENTS.md` (B1–B8, Q4, Q5) และ 4 ข้อใน `docs/AUDIT_REPORT.md`
- [ ] สำรองฐานปัจจุบัน แล้วรัน `npm run db:seed` บน `water_plant` (seeder `records-viewall` และ `sales-discount` ยังไม่ได้รัน)
- [ ] ตั้ง `.env` ตามข้อ 2, `JWT_SECRET` ใหม่, เปลี่ยนรหัส admin
- [ ] ตั้งค่า → ข้อมูลร้าน: ชื่อ ที่อยู่ เบอร์โทร ข้อความท้ายบิล (ใช้บนใบบิล 80mm และใบแจ้งหนี้), ค่าล้างต่อถัง, วันเตือนหนี้ค้าง
- [ ] ตั้งค่า → สินค้าและราคาตั้งต้น, พนักงาน (ติ๊ก "ຄົນລ້າງ" ให้คนล้างถัง), บัญชีเงินของแต่ละคน (ແມ່ຕິມ, ປ໋ອບ, ຂຽວ) และบัญชีธนาคาร, รถ, หมวดรายจ่าย
- [ ] ลูกค้า: ตัวแทน 3 รายพร้อมราคาเฉพาะและอัตราแถม (ปกติ 12%), ลูกค้าปลีก
- [ ] สร้างบัญชีผู้ใช้ตามบทบาทจริง (ข้อ 5)
- [ ] ตั้งสำรองข้อมูลรายวันและทดลองกู้ลงฐานอื่นหนึ่งครั้ง
- [ ] ทดลองพิมพ์ใบบิล 80mm กับเครื่องพิมพ์จริง

**วันแรก**
- [ ] เงิน → "ຍອດຍົກມາ" เงินที่แต่ละคนถืออยู่และในธนาคาร (ครั้งเดียว)
- [ ] สาง → "ປັບສາງ" → "ຍອດຍົກມາ" ฝา น้ำยา และถังเปล่าที่นับได้จริง (ครั้งเดียวต่อสินค้า) ตั้งขั้นต่ำที่ ตั้งค่า → สินค้า; ไม่ใส่ฝาก่อน บันทึกการล้างที่ใช้ฝาจะไม่ผ่าน
- [ ] ยอดค้างเก่าของตัวแทน: ระบบยังไม่มีวิธีบันทึกหนี้ยกมา รอเจ้าของตอบ B8 แล้วผู้พัฒนาเพิ่มให้ก่อนวันแรก
- [ ] ถังแถมเดือนแรก: ยอดเดือนก่อนอยู่ในสมุด ใช้ "ກຳນົດເອງ" ในแถบຕຸກແຖມ ใส่จำนวนตามสมุด
- [ ] สิ้นวัน: นับเงินสดของแต่ละคน เทียบกับระบบ และดูแถบ "ຕຸກລ້າງທຽບຕຸກອອກ"
- [ ] รัน `npm run check:integrity` ต้องได้ 0 ไม่ตรง

**สิ้นเดือนแรก**
- [ ] กด "ຄິດໄລ່ຕຸກແຖມ" หลังเดือนก่อนจบ ตรวจจำนวนกับสมุด
- [ ] เทียบใบแจ้งหนี้ตัวแทน ค่าล้างรายเดือน และรายงานกำไรกับตัวเลขที่เจ้าของจดเอง

## 9. ยังไม่มีในระบบ
- หน้าสต็อก ซื้อเข้า เงินเดือน หนี้
- การบันทึกหนี้ค้างยกมาของตัวแทน (รอ B8)
