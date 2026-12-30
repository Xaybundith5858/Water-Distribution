# ออกแบบฐานข้อมูลใหม่ (v2, 2026-11-06)

อ้างอิง: [REQUIREMENTS.md](REQUIREMENTS.md) · Stack: MySQL 8, Node.js Express (MVC), Sequelize, Vue + Vuetify
v2 ปรับจาก v1 หลังอ่านสมุดบันทึกจริง `ສາຂານ້ຳດື່ມ.xlsx` และตรวจฐานเก่า `water_dms`

## 1. ฐานเก่า water_dms: ผลตรวจ (อ่านอย่างเดียว)

| สิ่งที่พบ | จำนวน |
|---|---|
| ตาราง / view | 50 / 31 |
| ตารางรายการ (ขาย, บิล, รับเงิน, เที่ยวส่ง, สต็อก, รายจ่าย) | 0 แถวทุกตาราง |
| ลูกค้า | 17 แถว เป็นตัวอย่างทั้งหมด (ร้านค้าตัวอย่าง, test, test111) |
| พนักงาน | 12 แถว ตัวอย่าง (สมชาย ขับดี ...) |
| สินค้า | W20 13,000, REFILL20 4,000 |
| ใช้ต่อได้ | ชื่อโรงงานและเบอร์ใน `company_profile`, หมวดรายจ่าย 8 หมวด |

**สรุป: ไม่มีข้อมูลจริงที่ต้องย้าย** และโครงเก่าออกแบบเพื่อ "ส่งของหลายคันตามเส้นทาง" (delivery_routes, trips, crew, warehouses, containers 9 ตาราง) ซึ่งไม่ตรงกับธุรกิจจริงที่ตัวแทนมารับเอง

**แนะนำ**: สร้างฐานใหม่ `water_plant` + `water_plant_test` ด้วย Sequelize migration ไม่แก้ `water_dms` เก็บไว้จนระบบใหม่ใช้จริง แล้วค่อยลบ (ต้องได้อนุมัติ)

## 2. หลักการ

1. **ถังคือหน่วยหลัก เงินตามมา** ทุกรายการเก็บจำนวนถังและเงิน ระบบคำนวณเงินจาก ถัง × ราคา ไม่ให้พิมพ์ยอดเงินเอง
2. **แถม 12% ระบบคิดเอง** ปิดเดือนแล้วสร้างสิทธิ์เดือนถัดไป ตอนบันทึกรับน้ำ ระบบตัดสิทธิ์ฟรีก่อน ส่วนเกินคิดเงิน
3. **เงินผูกกับคนถือ** (`money_accounts` ต่อคน ต่อเงินสด/บัญชี) ทุกการรับ-จ่าย-ส่งต่อเงินเขียน ledger ยอด "ควรมี" ของแต่ละคนจึงมาจากระบบ เทียบกับเงินที่นับได้
4. **เทียบถังล้างกับถังออก** ถังที่จ่ายค่าล้างต้องเท่ากับถังขาย + แถม ต่อวัน ต่างเมื่อไรแจ้งเตือน
5. เงิน LAK = `BIGINT` ไม่มี FLOAT; เปอร์เซ็นต์เก็บเป็น basis point (`1200` = 12%) คำนวณด้วยจำนวนเต็ม
6. ไม่ลบเอกสาร ยกเลิกด้วย `status='VOID'` + เหตุผล + movement กลับ ทุกการแก้เขียน `audit_logs`
7. ไม่มี VAT (ภาษีเหมา) · snake_case · `timezone: '+07:00'` · `underscored: true`

## 3. กลุ่มตาราง (37 ตาราง ตาม model; ตารางรายละเอียดอยู่ข้อ 5)

```
ระบบ (6)        company_settings, roles, role_permissions, users, audit_logs, document_sequences
Master (8)      employees, customers, products, customer_prices, vehicles, suppliers,
                expense_categories, money_accounts
ขาย (7)         sales, sale_items, delivery_runs, bonus_periods,
                payments, payment_allocations, tank_movements
ผลิต/สต็อก (5)   production_batches, production_workers, stock_movements, purchases, purchase_items
เงิน (8)        expenses, money_movements, money_transfers, cash_counts,
                payrolls, salary_advances, debts, debt_transactions
```

## 4. ERD

```mermaid
erDiagram
  customers ||--o{ customer_prices : ""
  products ||--o{ customer_prices : ""
  customers ||--o{ sales : ""
  customers ||--o{ bonus_periods : "สิทธิ์แถมรายเดือน"
  delivery_runs ||--o{ sales : "รอบส่งเสาร์-อาทิตย์"
  vehicles ||--o{ delivery_runs : ""
  sales ||--|{ sale_items : ""
  products ||--o{ sale_items : ""
  customers ||--o{ payments : ""
  payments ||--|{ payment_allocations : ""
  sales ||--o{ payment_allocations : ""
  customers ||--o{ tank_movements : ""
  production_batches ||--|{ production_workers : ""
  employees ||--o{ production_workers : ""
  products ||--o{ stock_movements : ""
  suppliers ||--o{ purchases : ""
  purchases ||--|{ purchase_items : ""
  expense_categories ||--o{ expenses : ""
  employees ||--o{ payrolls : ""
  employees ||--o{ salary_advances : ""
  employees ||--o{ money_accounts : "คนถือเงิน"
  money_accounts ||--o{ money_movements : ""
  money_accounts ||--o{ cash_counts : ""
  debts ||--o{ debt_transactions : ""
  users }o--|| roles : ""
  roles ||--o{ role_permissions : ""
  users |o--o| employees : ""
```

## 5. รายละเอียดตาราง

### ระบบ
- **company_settings** (1 แถว): `name, phone, address, logo_path, receipt_footer, default_bonus_bp (1200), wash_rate (1000), tank_deposit_amount, debt_alert_days, go_live_date`
- **roles** `code, name` · **role_permissions** `role_id, permission_code` (รหัสสิทธิ์อยู่ในโค้ด)
- **users** `username UNIQUE, password_hash, role_id, employee_id NULL, is_active, last_login_at`
- **audit_logs** `user_id, action, table_name, record_id, before_json, after_json, ip, created_at`
- **document_sequences** `prefix, year, last_no` (lock แถวด้วย `FOR UPDATE`)

### Master
- **employees** `code, nickname (ປ໋ອບ, ຂຽວ), full_name, phone, position_id → list_items, monthly_salary BIGINT, is_washer BOOLEAN, is_active`
- **customers** `code, name, category ENUM('AGENT','RETAIL'), phone, address, village_id → areas, delivery_seq, lat, lng, bonus_bp INT (ตัวแทน 1200, ปลีก 0), credit_limit NULL, balance_due (cache), tanks_held (cache), deposit_required, deposit_balance (cache), note, is_active`
- **areas** (เพิ่ม 2026-11-07) `level ENUM('PROVINCE','DISTRICT','VILLAGE'), parent_id → areas, name, is_active` — แขวง > เมือง > บ้าน; UNIQUE (parent_id, name); CHECK แขวงไม่มี parent, อื่นต้องมี
- **list_items** (เพิ่ม 2026-11-07) `list_key, name, sort_order, is_active` — ตัวเลือกที่แก้ได้: `POSITION` ตำแหน่ง, `SKIP_REASON` เหตุผลข้ามการส่ง; ชื่อ list อยู่ในโค้ด
  - category เป็น ENUM เพราะพฤติกรรมต่างกันจริง (แถม, รับเอง vs ส่ง) ไม่ใช่แค่ป้ายชื่อ
- **products** `code, name, unit, kind ENUM('FILL','WATER','CAP','MATERIAL','TANK'), sale_price, is_sellable, track_stock, stock_qty (cache), min_stock, is_active`
  - ตั้งต้น: `FILL20` เติมน้ำถังตัวแทน, `W20` น้ำ ຈະເລີນຊັບ 20L, `CAP` ฝา, `CHEM` น้ำยา, `TANK20` ถังเปล่าโรงงาน
- **customer_prices** `customer_id, product_id, price, effective_from` → ราคาตัวแทนแต่ละคน (ກອງ 3,500 / ລັດ 3,000) เก็บประวัติเมื่อเปลี่ยนราคา
- **vehicles** `plate_no, name` · **suppliers** `name, phone, note`
- **expense_categories** ใช้ 8 หมวดเดิม + `WASH` ค่าล้าง, `DEBT` ชำระหนี้เก่า
- **money_accounts** `name, type ENUM('CASH','BANK'), holder_employee_id, bank_name, account_no, qr_image, is_active`
  - ตัวอย่าง: เงินสด ແມ່ຕິມ / เงินสด ປ໋ອບ / บัญชี ປ໋ອບ / เงินสด ຂຽວ / บัญชี ຂຽວ

### ขาย
- **sales** (1 แถว = 1 รอบรับ/ส่ง/ขาย)
  `sale_no, sale_date, shift ENUM('MORNING','EVENING','EXTRA'), channel ENUM('AGENT','WEEKEND','VILLAGE'), customer_id, delivery_run_id NULL, recorded_by, subtotal, discount, total, paid_amount (cache), balance_due (cache), payment_status, status ENUM('PENDING','COMPLETED','VOID'), void_reason, note`
- **sale_items** `sale_id, product_id, qty_total, qty_free, qty_charged, unit_price, line_total, free_reason ENUM('BONUS','GIFT') NULL`
  - `qty_charged = qty_total − qty_free`, `line_total = qty_charged × unit_price`
- **bonus_periods** `customer_id, period CHAR(7) '2026-11', base_qty, bonus_bp, entitled_qty, used_qty (cache), status ENUM('OPEN','CLOSED')` UNIQUE(customer_id, period)
- **delivery_runs** (เฉพาะรถโรงงาน เสาร์-อาทิตย์ + ส่งตามสั่ง) `run_date, shift, vehicle_id, driver_id, qty_loaded, qty_returned_full, status, note`
- **delivery_stops** (เพิ่ม 2026-11-06) `run_id, customer_id, seq, qty_planned, status PENDING/DELIVERED/SKIPPED/CARRIED, sale_id, skip_reason, carried_from_id, done_at, note` — UNIQUE (run_id, customer_id), sale_id, carried_from_id; CHECK DELIVERED ⇔ มี sale_id, SKIPPED ต้องมีเหตุผล
- **customers** เพิ่ม `district` (ເມືອງ) และ `delivery_seq` (ลำดับคิวในบ้าน) + index (district, village, delivery_seq)
  - ปิดรอบได้เมื่อ ขึ้นรถ − กลับมา = Σ qty_total ของบิลในรอบ
- **payments** `payment_no, paid_at, customer_id, amount, tank_count NULL (ตัวแทนจ่ายเป็นถัง), method ENUM('CASH','TRANSFER'), money_account_id (คนรับ), transfer_ref, status, note`
- **payment_allocations** `payment_id, sale_id, amount` (ตัดบิลเก่าสุดก่อน FIFO หรือเลือกบิลเอง)
- **tank_movements** `moved_at, customer_id, sale_id NULL, type ENUM('OUT','RETURN','DAMAGED','LOST','ADJUST'), qty, deposit_amount` — ถังโรงงานที่ลูกค้าปลีกถือ: OUT ตอนขายน้ำ, RETURN ถังเปล่าคืน, ADJUST ตั้งยอด/ยกเลิกบิล; deposit_amount + เก็บ / − คืน (ลูกค้าห้องเช่า deposit_required)

### ผลิต/สต็อก
- **production_batches** (1 แถว = ทีมล้างหนึ่งทีมในหนึ่งวัน/รอบ) `batch_date, shift, team_name ('ปกติ', 'ລ້າງຕອນແລງ', 'ເສົາທິດ'), qty_washed, caps_used, rate (1000), wage_total, note`
- **production_batches.plant_qty** (2026-11-10) ถังโรงงานในยอดล้าง ที่เหลือคือถังสาขา; null = บันทึกก่อนมีคอลัมน์
- **tank_intakes** (2026-11-10) `intake_no TI-, intake_date, customer_id (AGENT), qty, note, status, void_reason, voided_at, voided_by` สาขาเอาถังของตัวเองมาฝาก
- **tank_stock_moves** (2026-11-10) `moved_at, move_date, pool ENUM('AGENT','FULL','AGENT_FULL'), customer_id (AGENT/AGENT_FULL เท่านั้น), type ENUM('INTAKE','TAKE','WASH','LOAD','BACK','SALE','COUNT','VOID'), qty (+/−), counted (COUNT), ref_table, ref_id` → `customers.tanks_stored` = ผลรวม AGENT ต่อสาขา, ถังเต็มพร้อมส่ง = ผลรวม FULL (ไม่มี cache)
- **production_lines** (2026-11-10) `batch_id, employee_id NULL (นับแยกคน), customer_id NULL (= ถังโรงงาน), qty` ล้างถังของใคร กี่ถัง ใครล้าง; ผลรวม = qty_washed, ถังโรงงาน = plant_qty
- **customers.tanks_ready** (2026-11-10) ถังสาขาที่ล้างแล้ว รอมารับ (cache ของ pool AGENT_FULL); รอล้าง = tanks_stored − tanks_ready
- **wash_payments** (2026-11-10) `payment_no WP-, employee_id, paid_at, up_to, qty_x100, amount, money_account_id, status, void_*` จ่ายค่าล้างตามที่ล้าง; `production_workers.wash_payment_id` บอกว่าแถวไหนจ่ายแล้ว, `expenses.wash_payment_id` รายจ่าย WASH ของการจ่ายนั้น; (2026-12-11) `carry_in`/`carry_out` จ่ายเป็นพันกีบ: เงินออก = amount + carry_in − carry_out, `carry_out` < 1,000 ยกไปครั้งหน้าของคนนั้น; `payrolls.carry_in`/`carry_out` (2026-12-11) แบบเดียวกัน เศษต่อคนรวมทั้งสองตาราง
- **partners / profit_splits / profit_split_lines** (2026-12-30) ผู้ลงทุน (`share_bp` รวม 10000) และการแบ่งเงินรายเดือน `split_no PS-, period, split_on, collected, deposits, expenses, total, status, void_*`; แต่ละบรรทัดเก็บ % ที่ใช้ตอนนั้น; หักจากบัญชีไหนดูที่ `money_movements`; เงินออก `money_movements.source = 'SPLIT'` ไม่ใช่รายจ่าย
- **production_workers** `batch_id, employee_id, share_qty_x100 INT, wage_amount BIGINT, wash_payment_id NULL`
  - แบ่งเท่ากันตามคนในทีม เศษให้คนแรก (สมมติฐาน รอ B5)
- **stock_movements** `moved_at, product_id, type ENUM('PURCHASE','SALE','PRODUCE_USE','ADJUST','DAMAGE'), qty (+/−), ref_table, ref_id, note`
- **purchases** `purchase_no, purchased_at, supplier_id, total, currency CHAR(3) ('LAK','THB'), foreign_amount NULL, money_account_id, note, status`
- **purchase_items** `purchase_id, product_id, qty, unit_cost, line_total` → สต็อก + และสร้าง `expenses` อัตโนมัติ

### เงิน
- **expenses** `expense_no, expense_date, category_id, amount (LAK), currency, foreign_amount NULL, money_account_id (คนจ่าย), vehicle_id NULL, employee_id NULL, purchase_id NULL, payroll_id NULL, debt_transaction_id NULL, description, attachment_path, status`
  - กำไร-ขาดทุน ดึงต้นทุนจากตารางนี้ที่เดียว
- **money_movements** (ledger) `moved_at, money_account_id, amount (+/−), source ENUM('PAYMENT','EXPENSE','TRANSFER','ADVANCE','DEBT','OPENING','ADJUST'), ref_table, ref_id`
- **money_transfers** `transferred_at, from_account_id, to_account_id, amount, note` (ຂຽວ ส่งเงินให้ ປ໋ອບ, ฝากเงินสดเข้าบัญชี)
- **cash_counts** `money_account_id, counted_at, system_balance, counted_amount, diff, note, counted_by` → "ເຫລືອຕົວຈີງ"
- **sales.opening_amount** (migration `20261107000003`) หนี้ยกมาก่อนใช้ระบบ: บิลไม่มีรายการ, `grand_total = total + deposit_amount + opening_amount`, ไม่นับเป็นรายได้
- **payrolls** `employee_id, period CHAR(7), wash_qty_x100, wash_amount, monthly_salary, extra_amount, advance_deducted, net_amount, status ENUM('DRAFT','PAID'), money_account_id, paid_at`
- **salary_advances** `employee_id, advanced_at, amount, money_account_id, payroll_id NULL` → "ເບີກກ່ອນ"
- **debts** `direction ENUM('PAYABLE','LOAN_OUT'), title ('ໜີ້ປີ 2024', 'ໜີ້ແປງລົດ', 'ອ້າຍລັດຢືມ'), customer_id NULL, party_name, principal, opened_at, balance (cache), status` (รอ B7)
- **debt_transactions** `debt_id, txn_at, amount, money_account_id, note`

## 6. Flow ด้วยตัวเลขจริงจากสมุด

**A. ตัวแทนรับน้ำต้นเดือน (ตัดแถมอัตโนมัติ)** ອ້າຍລັດ เดือน 11 สิทธิ์แถม 750 ถัง ราคา 3,000
```
1 พ.ย. รับ 285 ถัง  → ฟรี 285 (สิทธิ์เหลือ 465)  เงิน 0
2 พ.ย. รับ 232 ถัง  → ฟรี 232 (สิทธิ์เหลือ 233)  เงิน 0
3 พ.ย. รับ 232 ถัง  → ฟรี 232 (สิทธิ์เหลือ   1)  เงิน 0
4 พ.ย. รับ 120 ถัง  → ฟรี   1 + คิดเงิน 119      = 357,000   (วันที่ 4 เป็นตัวอย่าง)
```
(1-3 พ.ย. เป็นตัวเลขจริง สมุดคำนวณสิทธิ์เหลือ 1 ถังเหมือนกัน)

**B. ปิดเดือนสร้างสิทธิ์** ຍອດ ອ້າຍລັດ เดือน 10: คิดเงิน 6,249 ถัง
`entitled = ceil(6,249 × 1,200 / 10,000) = 750`; มีเศษปัดขึ้นเสมอ (24.36 → 25) เจ้าของยืนยัน B1 2026-11-07

**C. ตัวแทนจ่ายเป็นถัง** ອ້າຍລັດ ค้าง 1,590 ถัง จ่ายเงินสดให้ ປ໋ອບ
```
payment: tank_count 1,590 × 3,000 = 4,770,000 → money_account "เงินสด ປ໋ອບ" +4,770,000
allocation: ตัดบิลเก่าสุดก่อนจนครบ 4,770,000
```

**D. ค่าล้าง** 1 ก.ย. ทีมปกติ ล้าง 536 ถัง มาทำงาน 4 คน (ພອນ, ນ້ອຍ, ເນຍ, ແຈັກ)
```
wage_total = 536 × 1,000 = 536,000 → คนละ 134,000 (134 ถัง)
```
ระบบเทียบ: ถังล้างทุกทีมวันนั้น vs ถังออก (ขาย + แถม) ทุกช่องทาง ต้องเท่ากัน

**E. ยอดเงินของแต่ละคน** สิ้นเดือน
```
เงินสด ປ໋ອບ ตามระบบ = ยกมา + รับเงิน − จ่าย ± โอน = 16,218,000
นับได้ 16,000,000 (ตัวอย่าง) → cash_counts.diff = −218,000 แสดงในรายงาน
```
(16,218,000 คือยอด "ເຫລືອຕົວຈີງ" ของ ປ໋ອບ เดือน 10 ในสมุด)
```

## 7. ตัดออกจากระบบเก่า

| water_dms | ใหม่ | เหตุผล |
|---|---|---|
| sales_orders → delivery_trips → invoices | `sales` เอกสารเดียว | ตัวแทนมารับเอง รถส่งมีแค่เสาร์-อาทิตย์ |
| delivery_routes/stops/crew (8 ตาราง) | `delivery_runs` ตารางเดียว | รถคันเดียว |
| warehouses, container_* (5 ตาราง) | `tank_movements` | คลังเดียว |
| VAT, customer_type_prices, lookup_values | ตัดออก | ภาษีเหมา / ราคาตามคน / ENUM ในโค้ด |
| bank_accounts | `money_accounts` ต่อคนถือ | เงินอยู่กับ ແມ່ຕິມ, ປ໋ອບ, ຂຽວ |
| 31 views | ทำ report ใน service | ดูแลง่ายกว่า migration views |

เพิ่มใหม่ที่ระบบเก่าไม่มี: `bonus_periods`, `production_workers` (ค่าล้างรายคน), `money_transfers`, `cash_counts`, `salary_advances`, `debts`

## 8. ขั้นต่อไป
1. เจ้าของตอบ B1-B8, Q4, Q5
2. `git init` + โครง backend/frontend + Sequelize migration ของ 34 ตาราง + seed (บทบาท, หมวดรายจ่าย, สินค้า, ตัวแทน 3 ราย)
3. เทสต์บน `water_plant_test`: แถม 12%, จ่ายเป็นถัง, ค่าล้าง, ยอดเงินรายคน
