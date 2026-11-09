# ໂຮງງານນ້ຳດື່ມຈະເລີນຊັບ — ระบบบริหารโรงงานน้ำดื่ม

โรงงานล้างถังและเติมน้ำ 20 ลิตร (ນາທົ່ມ) ขายให้ตัวแทน 3 ราย ขายปลีกเสาร์-อาทิตย์ และขายในหมู่บ้าน
Requirement: `docs/REQUIREMENTS.md` · Schema: `docs/DB_DESIGN.md` · Design: `docs/DESIGN_SYSTEM.md` · Deploy: `docs/DEPLOYMENT.md` · คู่มือ: `docs/USER_GUIDE_LO.md`

## Stack และพอร์ต
| ส่วน | เทคโนโลยี | ชุดจริง | ชุดทดสอบ |
|---|---|---|---|
| DB | MySQL 8 | `water_plant` | `water_plant_test` |
| backend | Node 24, Express 5 (MVC), Sequelize 6 | 3210 | 3211 |
| frontend | Vue 3, Vuetify 4, Pinia, vue-i18n, Vite | 5210 | 5211 |

`.claude/launch.json` มี `backend`, `frontend`, `backend-test`, `frontend-test`
ฐานเก่า `water_dms` (ข้อมูลตัวอย่างล้วน) เก็บไว้เฉย ๆ ห้ามแก้ ลบได้เมื่อเจ้าของอนุมัติ

## คำสั่ง
```
cd backend && npm test          # สร้าง water_plant_test ใหม่ทั้งหมด แล้วรันเทสต์
cd backend && npm run db:migrate # ฐานจริง: สำรองก่อนทุกครั้ง
cd backend && npm run db:seed    # ข้อมูลระบบ (บทบาท, หมวดรายจ่าย, สินค้า, admin) idempotent
cd frontend && npm run build
cd backend && npm run db:backup       # backups/<db>-<เวลา>.sql.gz; กู้: node scripts/restore-db.js <file> --into <db>
cd backend && npm run user -- list     # จัดการบัญชี (add/reset/disable) รหัสผ่านผ่าน USER_PASSWORD
```
Production: `FRONTEND_DIST=../frontend/dist` ให้ backend เปิดหน้าเว็บด้วย ดู `docs/DEPLOYMENT.md`

## บัญชี
- ฐานจริง: `ADMIN_USERNAME` / `ADMIN_PASSWORD` ใน `backend/.env`
- ฐานทดสอบ: ค่าเดียวกันใน `backend/.env.test` (seed ทุกครั้งที่ `npm test`)
- ห้ามเขียนรหัสผ่านลงไฟล์อื่น

## กฎที่ห้ามผิด
- เงิน LAK เป็น `BIGINT` จำนวนเต็ม ห้าม float; เปอร์เซ็นต์เป็น basis point (`1200` = 12%) ใช้ `src/utils/money.js`
- Schema อยู่ใน migration (raw SQL + CHECK) ห้าม `sync()`; แก้ schema = migration ใหม่ + แก้ model ให้ตรง (`test/schema.test.js` ตรวจ)
- ทุกเทสต์ require `./helpers` ก่อน src (guard ชื่อฐานต้องเป็น `water_plant_test`)
- ไม่ลบเอกสาร: `status='VOID'` + เหตุผล + movement กลับ; ยอด cache อัปเดตใน transaction เดียวกับ ledger
- เลขเอกสารจาก `documentNumberService.next(prefix, transaction)` เท่านั้น
- ส่วนลดและถังฟรี (`gift_qty`) ต้องมี `sales.discount`
- สิทธิ์: รหัสใน `backend/src/utils/permissions.js` + `frontend/src/router/nav.js`; ADMIN มีทุกสิทธิ์; `users.manage` เฉพาะ ADMIN
- ราคาขายมาจาก `customer_prices` / `products.sale_price` ห้ามรับราคาจาก request; พนักงานแก้ราคาตอนขายไม่ได้
- ชำระเงินมีแค่ CASH / TRANSFER (QR = โอน); ไม่มี VAT (ภาษีเหมา ลงรายจ่าย TAX)
- หน้าจอไม่แสดงตัวเลขสมมติ ไม่มีข้อมูลให้แสดง empty state

## ธุรกิจหลัก (ยืนยันจากสมุดบันทึกจริง)
- ตัวแทนรับรอบละ ~120 ถัง ราคาตามคน; แถม 12% ของถังคิดเงินเดือนก่อน ตัดสิทธิ์ฟรีก่อนแล้วค่อยคิดเงิน
- ตัวแทนจ่ายเป็นงวด นับเป็นถัง; เงินอยู่กับคน (ແມ່ຕິມ, ປ໋ອບ, ຂຽວ) → `money_accounts` ต่อคน
- ค่าล้าง 1,000/ถัง แบ่งเท่ากันตามคนในทีมของวันนั้น
- ເສົາທິດ = เสาร์-อาทิตย์, ຈັນ-ສຸກ = จันทร์-ศุกร์

## สถานะล่าสุด (2026-11-06)
- Phase 1 วิเคราะห์: เสร็จ; เจ้าของตอบแล้ว 2026-11-06 (ตาราง "คำตอบเจ้าของ" ใน `docs/REQUIREMENTS.md`) เหลือ B1 รูปแบบถังแถม และข้อยืนยันในคอลัมน์สุดท้าย
- Phase 2 ฐานข้อมูล: 34 ตาราง migration + seed บน `water_plant` และ `water_plant_test`, models ครบ
- โครง backend: auth (login, me, JWT 8h), permission middleware, error handler, money utils, เลขเอกสาร; เทสต์ 13/13
- โครง frontend: login, sidebar ตามสิทธิ์, 3 ภาษา, dashboard ว่าง, หน้า module เป็น placeholder
- Phase 3 API: master, ราคาลูกค้า, ขาย + แถม 12%, รับเงิน (FIFO/ตามถัง), ค่าล้าง + เทียบถัง, เงินรายคน โอน นับเงิน รายจ่าย; เทสต์ 43/43 รายการ endpoint ใน `docs/API.md`
- seeder `20261106000002-records-viewall` ยังไม่ได้รันบน `water_plant` (รันบนฐานทดสอบแล้ว)
- Phase 4 หน้าจอ: ขาย + ถังแถม, รับเงิน, ค่าล้าง + เทียบถัง + ค่าล้างรายเดือน, เงินรายคน (ส่งต่อ/ยอดยกมา/นับเงิน), รายจ่าย, ลูกค้า + ราคา, ตั้งค่า (พนักงาน บัญชีเงิน สินค้า รถ หมวด ผู้ขาย); ตรวจ 144 หน้า 3 ภาษา 6 ขนาดจอ
- ชิ้นกลาง frontend: `useList`, `useLookup`, `useApiError`, `MasterCrud`, `VoidDialog`, `utils/format.js`; เวลาจาก API เป็น `createdAt` (camelCase)
- Phase 5 รายงาน: `reportService` (dashboard, สรุปขาย, ลูกหนี้, ใบแจ้งหนี้ตัวแทนรายเดือน, กำไร), หน้าภาพรวม, หน้ารายงาน 4 แท็บ, ใบบิล 80mm `/print/sale/:id` (`?preview=1` ไม่เปิดหน้าต่างพิมพ์); เทสต์ 50/50
- Phase 6 ภาษา/ฟอนต์: key ครบ 376 ทั้ง 3 ภาษา ไม่มีข้อความ hard-code; bundle Phetsarath OT (woff2) เลิกใช้ Google Fonts; ตัวลาว/ไทยเล็กขยาย 1px; ตรวจ 288 หน้า (16 หน้า x 3 ภาษา x 6 จอ) ไม่ล้น ไม่ตัดข้อความ
- Phase 7 audit: รายงาน `docs/AUDIT_REPORT.md`; แก้ STAFF ให้ส่วนลด/ถังฟรีได้ (สิทธิ์ใหม่ `sales.discount`), ตัวเลขข้อความแบบ `1e3`, ล็อก login 10 ครั้ง/15 นาที; `npm run check:integrity` ตรวจยอด cache กับเอกสาร 9 ข้อ (อ่านอย่างเดียว ใช้กับฐานจริงได้); เทสต์ 65/65
- seeder `records-viewall` และ `sales-discount` ยังไม่ได้รันบน `water_plant`; รอเจ้าของตัดสิน 4 ข้อใน AUDIT_REPORT
- Phase 8 ส่งมอบ: สคริปต์สำรอง/กู้คืน (ทดสอบกู้ลงฐานทดสอบ checksum ตรง 36 ตาราง), backend เปิด frontend/dist + security headers + ปฏิเสธ JWT_SECRET อ่อนใน production, สคริปต์จัดการผู้ใช้, `docs/DEPLOYMENT.md` (checklist วันเริ่มใช้), `docs/USER_GUIDE_LO.md`
- หน้าผู้ใช้: ตั้งค่า → ผู้ใช้ระบบ (ADMIN) + API `/users`, `/roles`; ไม่ลบบัญชี, กันเปลี่ยนตัวเอง, กัน ADMIN คนสุดท้าย; เทสต์ 72/72 i18n 404 key
- หน้าสิทธิ์ของบทบาท: ตั้งค่า → สิทธิ์ของบทบาท (ADMIN) + `/roles/permissions`; สิทธิ์ที่ต้องมีคู่กันอยู่ใน `IMPLIES` ของ `permissions.js` (API และหน้าจอใช้กฎเดียวกัน); เทสต์ 77/77 i18n 451 key
- หน้าข้อมูลร้าน: ตั้งค่า → ข้อมูลร้าน (settings.manage) + `/settings/company` (ชื่อ ที่อยู่ เบอร์ ท้ายบิล ค่าล้าง วันเตือนหนี้); เทสต์ 82/82 i18n 465 key
- หน้าสาง: คงเหลือ + ใกล้หมด, ปรับสาง (ยอดยกมา/นับสาง/เสียหาย), ประวัติเคลื่อนไหว, ซื้อเข้า (`stockService`, ลงรายจ่าย EX + ตัดเงินใน transaction เดียว, ยกเลิกคืนสาง/เงิน); เทสต์ 89/89 i18n 510 key
- หน้าตาแบบ B (branch `ui-premium`): tokens ใหม่ + `styles/app.css`, sidebar/topbar breadcrumb, login สองฝั่ง, `KpiCard`, ภาพรวมมีกราฟ 7 วัน + กล่องต้องจัดการ + บิลล่าสุด, เงินแยกกลุ่มบัญชี; ตรวจ 180 หน้า (10 หน้า x 3 ภาษา x 6 จอ) ไม่ล้น; รายละเอียด `docs/DESIGN_SYSTEM.md`
- คิวส่งน้ำ (2026-11-06): เมนู ສົ່ງນ້ຳ `/delivery` + `/delivery/:id` (มือถือก่อน), `deliveryService`, ตาราง `delivery_stops`, ลูกค้ามี `district` + `delivery_seq`; ส่งแล้ว = บิลขาย WEEKEND + รับเงินทันทีได้, ข้ามต้องมีเหตุผล, ปิดเที่ยวยกจุดที่เหลือไปเที่ยวถัดไป; สิทธิ์ `delivery.view/manage`; เทสต์ 102/102 i18n +73 key; รันบน `water_plant` แล้ว 2026-11-06 (สำรอง `backups/water_plant-20261106-185346.sql.gz`)
- รายการแก้ได้ + ถังโรงงาน (2026-11-06, migration `20261107000002` + seeder `list-defaults`): ตาราง `areas` (แขวง>เมือง>บ้าน, ลูกค้าเก็บ `village_id`) และ `list_items` (POSITION, SKIP_REASON) แก้ที่ ตั้งค่า → ສະຖານທີ່ / ລາຍການເລືອກ; ห้าม hard-code ตัวเลือก; รหัสลูกค้า/พนักงานระบบรันเอง (อ่านอย่างเดียว); บัญชีเงินใช้ได้ทุกวิธีจ่าย; ค่าล้างนับแยกคน (`workers`) หรือรวมแบ่งเท่า; ขายน้ำ = ถังโรงงานออก, `tanks_returned` ค่าเริ่ม = สลับเท่าที่ถือ, ลูกค้า `deposit_required` จ่ายมัดจำ `tank_deposit_amount` (50,000) ต่อถังที่ถือเพิ่ม อยู่ใน `sales.deposit_amount` ไม่นับเป็นรายได้; คืนถัง/ตั้งยอดที่ปุ่ม ຕຸກ หน้าลูกค้า; เทสต์ 112/112 i18n 671 key
- migration `20261107000002` + seeder `list-defaults` รันบน `water_plant` แล้ว 2026-11-06 (สำรอง `backups/water_plant-20261106-194408.sql.gz`); seeder `records-viewall`, `sales-discount` ยังไม่ได้รัน
- เงินเดือน + หนี้ยกมา (2026-11-06): หน้า ເງິນເດືອນ `/payroll` (ค่าล้าง + เงินเดือน + เพิ่ม − ເບີກລ່ວງໜ້າ; จ่าย = รายจ่าย WASH/PAYROLL เงินออกเฉพาะสุทธิ, ยกเลิกคืนทั้งหมด, เดือนที่จ่ายแล้วแก้ค่าล้างไม่ได้) `payrollService`; ໜີ້ຍົກມາ = บิลไม่มีรายการ `sales.opening_amount` เลข OB ปุ่มในหน้าขาย (settings.manage) ไม่นับรายได้; integrity 12 ข้อ; เทสต์ 119/119 i18n 709 key; เมนู ໜີ້ เอาออก (เจ้าของตอบ B7: หนี้โรงงานลงรายจ่าย)
- migration `20261107000003` (opening_amount) รันบน `water_plant` แล้ว 2026-11-06 (สำรอง `backups/water_plant-20261106-201508.sql.gz`); integrity 12 ข้อผ่าน
- คู่มือ PDF (2026-11-06): `docs/manual/User-Manual-LO.pdf` 55 หน้า ภาษาลาว (ขอบเขต, สิทธิ์, process, go-live, ทุกเมนู, ERD, FAQ); แก้ที่ `manual.html` แล้ว `node docs/manual/build-pdf.js <playwright> [chrome]` (ต้องมี pypdf); รูปใน `img/` ถ่ายจากฐานทดสอบที่ใส่ข้อมูลตัวอย่าง
- ติดตามถัง (2026-11-06): เที่ยวส่งมี `summary.empties_returned` + `stops[].empties` (ถังเปล่ารับคืน), รายงาน → ຕຸກໂຮງງານ `/reports/tanks` (ถือรายคน, บนรถ, ออก/คืนในช่วง); ไม่มีสต็อกถังเต็ม (เจ้าของไม่เลือกข้อ 3); เทสต์ 123/123 i18n 727 key; บ้านเมืองໄຊທານີ 97 บ้านใส่ฐานจริงแล้ว (สำรอง `backups/water_plant-20261106-215601.sql.gz`)
- ถังโรงงาน (2026-11-06): เทียบล้างกับออก + ภาพรวมนับน้ำในถังโรงงาน (WATER) เป็นถังออกด้วย; pool ถัง = สต็อก TANK20 (ยอดยกมา/ซื้อ/เสียหายที่หน้าสาง) − ถือที่ลูกค้า − บนรถ = เหลือที่โรงงาน, ต่ำกว่า min_stock เตือนในกล่อง ຕ້ອງຈັດການ (TANK ไม่ขึ้นในเตือนสินค้าใกล้หมด); เทสต์ 125/125 i18n 736 key
- จัดคิวตอนเปิดเที่ยว (2026-11-07): ลูกศรขึ้น/ลงในหน้าต่าง ເປີດຖ້ຽວສົ່ງ, ถ้าย้ายส่ง `queue_order` (ทั้งรายการ) → บันทึก `delivery_seq` 1..n ต่อบ้านใน transaction เดียวกับเที่ยว (audit `QUEUE`); ราคาไม่ต้องผูกรายคน ใช้ราคาสินค้า FILL20 4,000 / W20 13,000; เทสต์ 126/126 i18n 737 key
- เตือนก่อนบันทึก + จำกัดรถ (2026-11-07): ฟอร์มเงินออก/เสียหาย/ฝา/เบิกล่วงหน้า/รับเงินเกินหนี้ เตือนก่อนกดบันทึก (`useFunds`); จุดส่งรับได้ไม่เกินที่เหลือบนรถ (409 `TRUCK_SHORT`, หน้าต่างส่งโชว์ ເທິງລົດເຫຼືອ N ຕຸກ) ส่วนที่ขาดเพิ่มเป็นจุดส่งเที่ยวถัดไป; เทสต์ 127/127 i18n 746 key
- ส่งไม่ครบ (2026-11-07, migration `20261107000004` คอลัมน์ `delivery_stops.qty_owed`): รถไม่พอ กดปุ่ม ສົ່ງ N ຕຸກກ່ອນ → บิลเท่าที่มี + ຍັງຂາດ ไปอยู่รายการ ຄ້າງຈາກຖ້ຽວກ່ອນ (ติ๊กไว้แล้ว) ตอนเปิดเที่ยวถัดไป; ยกเลิกบิลล้าง qty_owed; เทสต์ 128/128 i18n 749 key; รันบน `water_plant` แล้ว (สำรอง `backups/water_plant-20261107-014303.sql.gz`)
- ฟอร์ม ตาราง รายงาน (2026-11-07, branch `ui-forms-reports`): `DialogHeader`, `RowAction` (ไอคอน + tooltip), `DateField`/`MonthField` (DD/MM/YYYY), `ICON` ใน `utils/icons.js`, ช่องบังคับ `req()`; หน้ารายงานใหม่ (แท็บไอคอน, preset + ล้าง, KPI เทียบช่วงก่อน, กราฟรายวัน, สัดส่วน, อายุหนี้, ตารางเรียง/รวม, CSV, พิมพ์) ไม่แก้ API/การคำนวณ; ตรวจ 144 หน้า (16 x 3 ภาษา x 3 จอ) ผล `docs/QA_REPORT.md`; เทสต์ 128/128 i18n 793 key
- มาตรฐาน Enterprise (2026-11-07, branch `ui-enterprise`): เจ้าของคงสี A; ภาพรวมมีการ์ดเที่ยวส่ง + ต้องจัดการ 5 รายการ, `ErrorState` + ລອງໃໝ່ ทุกหน้ารายการ, แถบเตือนพื้นอ่อนขอบซ้าย, ปุ่มเพิ่มลูกค้าที่หัวหน้า; เทสต์ 128/128 i18n 801 key
- ถังแถม B1 (2026-11-07): เจ้าของยืนยัน 12% เฉพาะสาขา, คิดท้ายเดือน, เศษปัดขึ้นเสมอ (24.4 → 25) → `bonusEntitlement` ใช้ ceil; ฐานจริงยังไม่มี bonus_periods จึงไม่มีข้อมูลต้องแก้; เทสต์ 128/128
- ล้างข้อมูลทดลองฐานจริง (2026-11-07): `node scripts/clear-transactions.js --db <db> --yes` (ลำดับลบจาก FK, ปลดลิงก์ users.employee_id; `--keep-setup` เก็บพนักงาน บัญชีเงิน (ยอด 0) รถ ผู้ขาย) เหลือ 199 แถว (ผู้ใช้ บทบาท สินค้า หมวด บ้าน รายการเลือก ข้อมูลร้าน); สำรอง `backups/water_plant-20261107-122623.sql.gz`; ลองบนฐานทดสอบแล้วไล่ flow ตั้งต้น→ขาย→ส่ง→รับเงินผ่าน integrity 0
- ถังยกมา + นำเข้า/ส่งออก (2026-11-07, branch `import-export`): เพิ่มลูกค้ารับ `opening_tanks`/`opening_deposit` (มัดจำค่าเริ่ม = ถัง × `tank_deposit_amount`, `/company` ส่งเรทมัดจำ), หน้าต่าง ຕັ້ງຍອດ มัดจำตามถังเอง; `POST /customers/import` (dry_run, ทั้งไฟล์หรือไม่เลย, สูงสุด 2000) + หน้าต่าง ນຳເຂົ້າ Excel (แบบฟอร์ม .xlsx, หัวคอลัมน์ 3 ภาษา); ปุ่ม Excel ที่ลูกค้า ขาย รับเงิน รายจ่าย ล้าง รายงาน + ปุ่ม PDF (หน้าต่างพิมพ์); dependency ใหม่ `exceljs` 4.4.0 (โหลดเมื่อกด, audit: uuid moderate 2); เทสต์ 133/133 i18n 871 key
- ลูกค้าซ้ำ (2026-11-07, branch `customer-dupes`, migration `20261107000005` ตาราง `import_batches` + `customers.import_batch_id`): ตัวเลือกลูกค้าแสดง รหัส · ชื่อ · บ้าน · เบอร์ (`customerLabel`), `useLookups` โหลดทุกหน้า (เกิน 200 คนเลือกได้); นำเข้า: เบอร์ซ้ำ (`utils/phone.js` เทียบตัวเลข) ห้าม, ชื่อซ้ำแค่เตือน; ยกเลิกชุดนำเข้าได้ถ้ายังไม่มีเอกสาร (ปิดใช้งาน + ถัง/มัดจำ 0); `/customers/duplicates` + แถบเตือนหน้าลูกค้า; รวมลูกค้า (ชั้น 5) ยังไม่ทำ รอเจอกรณีจริง; เทสต์ 136/136 i18n 891 key; migration 20261107000005 รันบน `water_plant` แล้ว 2026-11-07 (สำรอง `backups/water_plant-20261107-184959.sql.gz`) integrity 12 ข้อผ่าน
- ภาพรวมแบบใหม่ (2026-11-08, branch `dashboard-v2`): KPI 4 ใบ (ขาย, รับเงินแยกสด/โอน, ค้างจากวันนี้, ลูกหนี้), กราฟรายรับ/รายจ่าย/กำไร 7 วัน/30 วัน/เดือนนี้ (`reports.profit`, SVG เขียนเอง `components/dashboard/`), วงกลมเงินสด/โอน (`reports.view`), ต้องทำ (มีปุ่มทำ), ถังโรงงานแถบซ้อน, เงินอยู่กับใคร; API เพิ่มฟิลด์อ่านอย่างเดียว; เทสต์ 136/136 i18n 908 key
- ฟอร์มบอกช่องที่ขาด (2026-11-08, branch `form-validation`): `useFormCheck` (`need`, `wholeNumber`, `check.submit/msg/reset/fromServer`) แทน `:disabled="!canSave"` 26 ฟอร์มใน 21 ไฟล์; ปุ่มบันทึกกดได้เสมอ กดแล้วช่องที่ขาดแดง + เลื่อนไปช่องแรก + แถบแจ้ง N ช่อง; DUPLICATE จาก server แดงที่ช่อง; ไม่แก้ API/การคำนวณ; i18n 925 key; รายละเอียด `docs/DESIGN_SYSTEM.md`
- ล็อกช่องเงินที่ระบบคิด (2026-11-08): `PayAmount` ຈ່າຍເຕັມ/ຈ່າຍບາງສ່ວນ ในขายและส่งน้ำ, `ConfirmMoney` ยืนยันเมื่อยังเหลือหนี้ (รวมหน้ารับเงิน + ปุ่ม ຈ່າຍໝົດໜີ້), มัดจำถังล็อกตามเรทมีปุ่มแก้เอง; ไม่แก้ API/การคำนวณ; i18n 946 key
- เปิดเที่ยวส่ง (2026-11-08, migration `20261108000001` `employees.is_driver`): คนขับเลือกได้เฉพาะพนักงานที่ติ๊ก ຂັບລົດໄດ້ (`NOT_DRIVER`); รถหรือคนขับที่มีเที่ยว OPEN ต้องปิดก่อน (`VEHICLE_BUSY`/`DRIVER_BUSY`); ลูกค้าที่ยังรอในเที่ยว OPEN อื่นใส่ซ้ำไม่ได้ (`CUSTOMER_ON_RUN`, หน้าต่างติ๊กไม่ได้); ถังขึ้นรถสูงสุด 100,000 + โชว์ถังอยู่โรงงาน เตือนเมื่อเกิน; ຄ້າງຈາກຖ້ຽວກ່ອນ แสดงลูกค้าครั้งเดียว (เฉพาะจุดส่งล่าสุดของลูกค้า จุดเก่าถือว่าจบเมื่อลูกค้าขึ้นเที่ยวใหม่แล้ว, carry_ids ใช้กฎเดียวกัน); เทสต์ 138/138 i18n 956 key; รันบน `water_plant` แล้ว (สำรอง `backups/water_plant-20261108-225242.sql.gz`)
- รายการตัวเลือกสด (2026-11-09): `useLookups` ใช้ ref ชุดเดียวต่อ entity + `setWriteHandler` ใน `api/http.js` บันทึกแล้วโหลดรายการที่เกี่ยวข้องใหม่ (เดิมฟอร์มที่เปิดค้างไม่เห็นพนักงาน/ลูกค้าใหม่จนกว่าจะ refresh); ไม่แก้ API
- เปลี่ยนเมนูไม่กะพริบ (2026-11-09): `useList` จำหน้าล่าสุดต่อ URL + เริ่มเป็น loading, ภาพรวมใช้ `pageMemory`, router prefetch หน้าเมนู; ไม่แก้ API
- ตุกแถม auto (2026-11-09): บิลแรกของเดือนของสาขา (`bonus_bp` > 0) สร้าง `bonus_periods` ของเดือนนั้นเอง (ถังคิดเงินเดือนก่อน × อัตรา ปัดขึ้น) + ปิดเดือนก่อนของสาขานั้น ใน transaction เดียวกับบิล (`bonusService.periodForSale`); quote แค่แสดงไม่บันทึก; ปุ่ม ຄິດໄລ່ໃໝ່ = คำนวณซ้ำหลังเพิ่มบิลเดือนก่อน; เลิก `bonus_missing`; เทสต์ 139/139
- ภาพรวมอ่านง่าย (2026-11-09): ใต้ยอดขายแยกบิลสาขา/ส่ง/ในบ้าน + มัดจำ, เงินเข้าแยกบิลวันนี้/หนี้เก่า (ขาย + มัดจำ = รับจากบิลวันนี้ + ค้าง), ⓘ บอกสูตร, กดการ์ดไปรายการวันนั้น (`?date=`), ลายจ่ายวันนี้, ถังเปล่ารับคืน + เหตุผลข้าม, กราฟเปิดที่เดือนนี้; API dashboard เพิ่มฟิลด์อ่านอย่างเดียว; เทสต์ 139/139 i18n 969 key
- ถังเปล่ารับคืน (2026-11-09): รับคืนได้ไม่เกินที่ลูกค้าถือก่อนบิล (ถังเต็มที่เพิ่งส่งไม่ใช่ถังเปล่า) API `TANKS_NOT_HELD` + `TankSwap` แดงที่ช่องและกันบันทึก ทั้งหน้าขายและส่งน้ำ; เทสต์ 139/139
- ช่องถังเปล่าล็อก (2026-11-09): `TankSwap` ล็อกค่าสลับเท่ากัน (ตามที่ระบบคิด) + ปุ่ม ✎ แก้เอง / ↺ กลับค่าระบบ ทั้งหน้าขายและส่งน้ำ; ไม่แก้ API; i18n 974 key
- ถัดไป: เจ้าของใส่ข้อมูลตั้งต้นตาม `docs/DEPLOYMENT.md` ข้อ 8 (A–F), deploy (พักไว้)
