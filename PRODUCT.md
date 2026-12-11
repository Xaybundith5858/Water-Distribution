# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Owner / Administrator (ADMIN):** checks the day, money, debts and tank pools, mostly on a tablet or a computer. Sets prices, staff, permissions and lists.
- **Office / money collector (OFFICE):** sells to agents (ສາຂາ) at the plant, receives cash and transfers, records washing and expenses. Uses a phone or the plant computer.
- **Delivery driver (STAFF):** runs the weekend delivery queue on a phone in the truck. Marks each stop delivered or skipped, collects money, and takes back empty tanks.

Confirmed by the owner 2026-12-11: the devices are as stated in `docs/REQUIREMENTS.md`.

## Product Purpose
This system runs one Lao drinking-water plant, ໂຮງງານນ້ຳດື່ມຈະເລີນຊັບ. The plant washes and fills 20-litre tanks, 300–600 a day. It sells them to three agents, delivers to homes on weekends, and sells in the village on weekdays.

The system replaces a hand-kept Excel notebook in which the money never matched the tanks. Success means:
- sales, money and tanks reconcile every day;
- each person's cash is known;
- wash pay is right.

## Positioning
- Built around this plant's real rules:
  - The money sits with people, not a company account.
  - Agents get 12% free tanks.
  - Wash pay is per tank, paid in whole thousands of kip with a carry.
  - Tanks are tracked by owner (the agent's tanks against the plant's).
- Lao first.

## Operating Context
- **Daily tasks that must be fastest** (owner, 2026-12-11):
  1. selling to agents (ຂາຍໃຫ້ສາຂາ);
  2. the delivery queue (ສົ່ງນ້ຳ);
  3. recording washing (ລ້າງຕຸກ);
  4. receiving money and checking debts (ຮັບເງິນ / ໜີ້).
- Agents come several rounds a day for about 120 tanks a round. Deliveries run in morning and evening rounds of about 100 tanks.
- Payment is cash or transfer only; a QR payment counts as a transfer. There is no VAT.
- Receipts are printed on 80 mm slips.

## Capabilities and Constraints
- Vue 3 + Vuetify 4 frontend; Express + MySQL backend.
- Money is integer LAK.
- Three UI languages: Lao (primary), Thai, English. The Lao font is Phetsarath OT.
- Permissions are set per role.
- Documents are never deleted, only voided with a reason.
- Prices come from the system and cannot be edited at sale.
- UI work must not change calculations, the API, permissions or the schema without the owner's approval.

## Evidence on Hand
- Real notebook: `ສາຂານ້ຳດື່ມ.xlsx`.
- Questionnaire: `คำตอบแบบสอบถาม - ระบบบริหารจัดการธุรกิจน้ำดื่ม.xlsx`.
- Customer import: `customer-xaythany.xlsx`.
- There are no testimonials or benchmarks. Screens must never show made-up numbers.

## Product Principles
1. Money and tanks must reconcile; correctness beats speed of entry.
2. The four daily tasks come first and take the fewest taps.
3. Show the system's computed values and lock them; allow manual override only on purpose.
4. Lao text has to read naturally for staff who are not technical.
5. Errors are visible and say what to do. Nothing fails silently.

## Accessibility & Inclusion
- Phone use in a truck or at the plant: touch targets at least 40 px (project standard), 44 px on the driver's delivery-run screen, readable in sunlight, one-hand flows.
