# API (Phase 3)

Base `/api`. All endpoints except `/health` and `/auth/login` need `Authorization: Bearer <token>`.
Money is whole kip (integer). Errors are `{ error: { code, message, details } }`; the `code` field carries
the business reason, e.g. `INSUFFICIENT_FUNDS`, `INSUFFICIENT_STOCK`, `PRICE_NOT_SET`, `OVERPAYMENT`, `HAS_PAYMENTS`.
Lists take `?page=&limit=` (max 200) and return `{ data, page, limit, total }`.

## Master data
| Method | Path | Permission |
|---|---|---|
| GET/POST | `/master/:entity` | read / write per entity |
| GET/PATCH | `/master/:entity/:id` | read / write per entity |
| GET | `/customers/:id/prices` | customers.view |
| POST | `/customers/:id/prices` `{product_id, price, effective_from}` | customers.manage |
| GET | `/customers/:id/tanks` → `{customer, deposit_rate, movements}` | customers.view |
| POST | `/customers/:id/tanks/return` `{qty, money_account_id?, note?}` | customers.manage |
| POST | `/customers/:id/tanks/adjust` `{tanks_held, deposit_balance?, note}` | customers.manage |
| POST | `/master/customers` รับเพิ่ม `{opening_tanks?, opening_deposit?, opening_note?}` (RETAIL; มัดจำค่าเริ่ม = ถัง × `tank_deposit_amount` ถ้า `deposit_required`) | customers.manage |
| PATCH | `/master/customers/:id` เปลี่ยน `category` ได้เมื่อไม่เคยมีบิล (`CUSTOMER_HAS_SALES`) และไม่มีถังหรือมัดจำค้าง (`CUSTOMER_HAS_TANKS`); แถวลูกค้ามี `has_bills` (อ่านอย่างเดียว) | customers.manage |
| POST | `/customers/import` `{rows:[{line?, name, category, phone?, district?, village?, address?, delivery_seq?, bonus_bp?, deposit_required?, opening_tanks?, opening_deposit?, note?}], dry_run?, file_name?}` → `{total, valid, invalid, warned, rows:[{line, name, errors:[{code, codes?, lines?}], warnings:[{code, codes?, lines?}]}]}`; error ห้ามบันทึก: INVALID, VILLAGE_NOT_FOUND, VILLAGE_AMBIGUOUS, AGENT_TANKS, PHONE_EXISTS (เบอร์ของลูกค้าที่ใช้งานอยู่, เทียบเฉพาะตัวเลข 856→0), PHONE_TWICE; warning ไม่ห้าม: NAME_EXISTS, NAME_IN_VILLAGE, NAME_TWICE; ไม่ใช่ dry_run บันทึกทั้งหมดเป็นชุดเดียว (`import_batches`) หรือไม่บันทึกเลย (400 + `details.rows`) → `{batch_id, codes}` สูงสุด 2000 แถว | customers.manage |
| GET | `/customers/import-batches` → `{data:[{id, file_name, row_count, status, undo_reason, creator, customers, in_use, can_undo}]}` 30 ชุดล่าสุด | customers.manage |
| POST | `/customers/import-batches/:id/undo` `{reason}` → ปิดการใช้งานลูกค้าในชุด + ตั้งถัง/มัดจำเป็น 0 (ADJUST) ได้เฉพาะเมื่อยังไม่มีเอกสาร (409 `BATCH_IN_USE` + `details.codes`, `ALREADY_UNDONE`) | customers.manage |
| GET | `/customers/duplicates` → `{data:[{reason:'PHONE'|'NAME_VILLAGE', customers:[{id, code, name, category, phone, village, balance_due, tanks_held}]}]}` ลูกค้าที่ใช้งานอยู่ เบอร์เดียวกัน หรือชื่อเดียวกันในบ้านเดียวกัน | customers.view |

Entities: `employees` (write settings.manage; salary hidden without payroll.manage), `customers` (customers.view / customers.manage),
`products` (products.manage), `vehicles`, `expense-categories` (settings.manage), `suppliers` (purchases.manage),
`money-accounts` (money.manage; balance hidden without money.view),
`areas` (customers.manage; `level` PROVINCE/DISTRICT/VILLAGE + `parent_id`, name unique per parent, level/parent fixed after create),
`list-items` (settings.manage; `list_key` POSITION / SKIP_REASON). Rows are deactivated (`is_active:false`), never deleted.
List filters: `?q=` search, `?active=true|false|all`, plus `category`, `kind`, `type`, `level`, `list_key` per entity;
id filters `?village_id=` (customers), `?parent_id=` (areas), `none` = empty.

- `code` of customers (A001 agents, C001 others) and employees (E001) is always made by the system, in order, never reused; a code in the request is ignored.
- PATCH changes only the fields sent; `null` clears an optional field (a required field sent as null is ignored).
- Customers return `village_id` plus `village, district_id, district, province_id, province`; employees return `position_id, position_name`.
- Plant tanks: a bill with WATER sends tanks out; `tanks_returned` (default: as many as the customer holds, up to the qty) comes back.
  Customers with `deposit_required` pay `company.tank_deposit_amount` per extra tank kept: `sales.deposit_amount`, inside `grand_total`
  but not in revenue (`total`). Giving back more than going out on a bill is refused (`USE_TANK_RETURN`): use `/tanks/return`,
  which pays the deposit back from a money account (`DEPOSIT` movement). Voiding a bill reverses its tanks (`TANKS_ALREADY_RETURNED` if gone).
- Payments: any active money account, whatever the method (cash and transfers may land in the same account).

## Sales and free tanks
| Method | Path | Permission |
|---|---|---|
| GET | `/sales?date_from&date_to&channel&shift&customer_id&status&payment_status` | sales.view |
| POST | `/sales/quote` (same body as create, saves nothing) | sales.create |
| POST | `/sales` `{sale_date, shift, channel, customer_id, discount?, note?, items:[{product_id, qty, gift_qty?}], payment?}` | sales.create (`payment` = `{method, money_account_id, amount, paid_at?}`; บิลย้อนหลังไม่ส่ง `paid_at` = วันที่ของบิล; ลูกค้าทั่วไป C0000 ค้างจ่ายไม่ได้ 409 `WALKIN_DEBT`) |
| GET | `/sales/:id` | sales.view |
| POST | `/sales/:id/void` `{reason}` | sales.void |
| POST | `/sales/opening` `{customer_id, sale_date, amount, note?}` opening debt (ໜີ້ຍົກມາ), number `OB-` | settings.manage |
| GET | `/bonus-periods?period&customer_id` | sales.view |
| POST | `/bonus-periods/generate` `{period}` (คำนวณใหม่; ปกติบิลแรกของเดือนของสาขาสร้างให้เอง) | customers.manage |
| POST | `/bonus-periods/manual` `{customer_id, period, entitled_qty, base_qty?, note}` | settings.manage |

- The price comes from the customer's price on the sale date, otherwise the product price. The client never sends prices.
- For an AGENT, FILL tanks first draw from the month's open bonus period and are split into a `BONUS` line (0 kip) plus a charged line.
  `gift_qty` is a separate `GIFT` free amount.
- `generate`: entitled = previous month's charged FILL tanks × bonus_bp, rounded half up. The previous month then closes,
  so free tanks do not carry over (assumption B1).
- A void needs its payments voided first. It returns stock and the free tanks used.
- Without `records.viewAll`, a user sees only the sales and payments they recorded.
- Opening debt is a bill without items: `opening_amount` = `grand_total` = `balance_due`, `total` 0. Payments settle it FIFO like any bill;
  it is not revenue (profit and channel totals skip it) and the agent statement lists it as type `OPENING`.

## Delivery queue (`delivery.view` / `delivery.manage`)
A run is one trip; its stops are in queue order. A delivered stop is a normal sale (channel WEEKEND, price from
`customer_prices`) linked by `sales.delivery_run_id`, with an optional pay-now payment (needs `payments.create`;
`amount` left out = whole bill). Closing or voiding a run marks waiting stops `CARRIED`; a later run takes them
via `carry_ids`. Voiding the sale of a delivered stop puts the stop back (`PENDING`, or `CARRIED` on a closed run).
A stop cannot take more full tanks (FILL/WATER) than are left on the truck (`qty_loaded` minus completed bills on the run):
409 `TRUCK_SHORT` with `details.left`; the bill is rolled back. Deliver what is left and send `qty_owed` (tanks still owed):
the stop then waits in `/delivery/carryover` (status DELIVERED, `qty_planned` = owed) and `carry_ids` puts it on the next run.
Voiding that bill clears `qty_owed`.
| Method | Path | Permission |
|---|---|---|
| GET | `/delivery/route-options` (districts → villages, customer counts; `busy` = open runs' run_no/vehicle_id/driver_id; `tank_pool` = plant tanks or null) | delivery.view |
| GET | `/delivery/route-customers?district=&villages=` (queue order; `on_run` = run_no when still waiting on an open run; `date` (default today) gives `received_on_date {bills, qty}` = water already billed to that customer that day, null when none; `last_qty` = water tanks on the latest bill before `date`, null when none) | delivery.view |
| GET | `/delivery/carryover` | delivery.view |
| GET/POST | `/delivery/runs` (GET: date_from, date_to, status, driver_id, vehicle_id; POST: run_date, shift, vehicle_id, driver_id, qty_loaded, carry_ids[], customer_ids[], optional queue_order[] = whole route list in the new order, saved as delivery_seq 1..n per village in the same transaction) | view / manage |
| GET | `/delivery/runs/:id` (stops with `tanks`, `empties`; summary incl. `tanks_left`, `empties_returned`) | delivery.view |
| POST | `/delivery/runs/:id/stops` (customer_id, qty_planned?, note?) | delivery.manage |
| POST | `/delivery/runs/:id/stops/:stopId/move` (direction up/down) | delivery.manage |
| POST | `/delivery/runs/:id/stops/:stopId/deliver` (items, discount?, payment?) | delivery.manage |
| POST | `/delivery/runs/:id/stops/:stopId/skip` (reason) · `/reopen` | delivery.manage |
| POST | `/delivery/runs/:id/stops/:stopId/pin` (lat, lng from the phone GPS; only the customer's lat/lng change, any run status, audit PIN) | delivery.manage |
| POST | `/delivery/runs/:id/close` (qty_returned_full ≤ qty_loaded) · `/void` (reason; no delivered stops) | delivery.manage |

Errors: `RUN_NOT_OPEN`, `STOP_NOT_PENDING`, `STOP_NOT_SKIPPED`, `STOP_EXISTS`, `HAS_SALES`.

## Payments
| Method | Path | Permission |
|---|---|---|
| GET | `/payments?date_from&date_to&customer_id&method&money_account_id&status` | payments.view |
| POST | `/payments` `{customer_id, amount? \| tank_count?, method, money_account_id, paid_at?, transfer_ref?, allocations?}` | payments.create (ต้องตรงประเภทบัญชี: CASH → CASH, TRANSFER → BANK ไม่งั้น 409 `ACCOUNT_METHOD`) |
| GET | `/payments/:id` | payments.view |
| POST | `/payments/:id/void` `{reason}` | payments.void |

- `tank_count` sets the amount to tanks × the current FILL price. If both are sent, they must match.
- CASH goes into a CASH account and TRANSFER into a BANK account.
- Without `allocations`, the payment settles the oldest bills first. Paying more than is owed is refused (no prepayment rule yet).

## Production (washing)
| Method | Path | Permission |
|---|---|---|
| GET/POST | `/production/batches` `{batch_date, qty_washed, worker_ids[], shift?, team_name?, caps_used?, plant_qty?}` (`plant_qty` = plant tanks in the wash, ≤ qty_washed; not sent = washed − agent tanks dropped off that day and not washed yet) | production.view / production.manage |
| GET | `/production/batches/:id` | production.view |
| POST | `/production/batches/:id/void` `{reason}` | production.manage |
| GET | `/production/reconcile?date_from&date_to` (washed vs tanks out per day: FILL + WATER, `tanks_water` = plant-tank water) | production.view |
| GET | `/production/wages?period=YYYY-MM` | payroll.manage |

The wage is qty × `company_settings.wash_rate`, split equally. Leftover kip goes to the first workers listed (assumption B5).
Caps are taken from CAP stock. A batch cannot be added or voided for a worker whose month is already paid (409 `PAYROLL_PAID`).

## Tanks at the plant (2026-11-10)
| Method | Path | Permission |
|---|---|---|
| GET/POST | `/tank-intakes` `{intake_date, customer_id (AGENT), qty, note?}` (number TI-YYYY-NNNNN; list filters date_from, date_to, customer_id, status) | production.view / production.manage |
| POST | `/tank-intakes/:id/void` `{reason}` | production.manage |
| GET | `/tank-stock?date=` → `{full {counted, qty, last_count}, empty_at_plant, at_plant, agents [{id, name, stored, ready, unwashed, brought, washed, taken}], wash {brought, washed, pending}}` | dashboard.view |
| POST | `/tank-stock/count` `{counted, note?}` (sets the full tanks ready; the first count is the opening figure) | stock.manage |

Ledger `tank_stock_moves` (signed rows, a voided document gets cancelling rows):
- AGENT pool per agent = `customers.tanks_stored`: + drop-off, − FILL tanks on the agent's bills (free ones too). May go below zero (a drop-off not recorded); the sale quote returns `stored {before, take, after}`.
- AGENT_FULL pool per agent = `customers.tanks_ready` (washed, full, waiting for pickup): + the agent's wash lines, − FILL tanks on the agent's bills. Not washed yet = `tanks_stored − tanks_ready`. The quote's `stored` also has `ready`.
- FULL pool (plant full tanks ready): + `plant_qty` of a wash, − `qty_loaded` when a run opens, + `qty_returned_full` when it closes, − WATER sold without a run. Delivered water comes off the truck. `/delivery/route-options` returns `full`; the dashboard returns `prep {full, waiting {stops, tanks}, usual {tanks, days} | null, agents_stored}`.

Wash record by owner (2026-11-10): `POST /production/batches` takes `lines [{employee_id?, customer_id (AGENT) | null (plant), qty}]` instead of `workers` / `qty_washed` / `plant_qty`. Every line with `employee_id` = counted per person (each washer's pay = their lines); none = counted together (send `worker_ids`, the wage splits evenly). `qty_washed` and `plant_qty` are the totals of the lines; the record returns `lines` with employee and customer. The old body still works.

## Tank guards (2026-11-10)
Once the full tanks were counted the first time (`/tank-stock/count`, the go-live count) every save keeps: full tanks >= 0, empty plant tanks at the plant (= tanks at the plant - full) >= 0, and per agent 0 <= washed-waiting <= stored. A save that would break one is refused with 409 and the numbers in `details` (`qty, at_plant, full, empty` or `name, stored, ready, unwashed`):

| Code | Where |
|---|---|
| `NOT_ENOUGH_EMPTIES` | wash (plant tanks), stock COUNT/DAMAGE that lowers TANK stock, voiding a TANK purchase, more tanks set on a customer |
| `NOT_ENOUGH_FULL` | run load, water sold at the plant |
| `FULL_OVER_PLANT` | full-tank count above the plant tanks at the plant (always, also the first count) |
| `AGENT_NOT_WAITING` | wash line of an agent above their tanks waiting to wash |
| `AGENT_TANKS_NOT_STORED` / `AGENT_TANKS_NOT_WASHED` | agent bill taking more FILL than stored / washed |
| `BACK_OVER_LEFT` | closing a run with more full tanks back than are left on the truck (always) |
| `TANKS_USED` | voiding a wash, run, drop-off or bill whose tanks were used since (void the later ones first) |

Broken full tanks: count the full tanks again first, then take the broken ones out at the stock page.

## Wash pay as you go (`payroll.manage`, 2026-11-10)
| Method | Path | Notes |
|---|---|---|
| GET | `/wash-pay/unpaid?up_to=` | per person: unpaid wash wages up to that day (`batches, first_date, last_date, qty_x100, amount`) + `total`. Months already settled by a payslip are left out |
| POST | `/wash-pay` `{employee_id, money_account_id, paid_on?, up_to?, expected_amount?, note?}` | number `WP-`; pays every unpaid wage of that person up to `up_to`, books one WASH expense (`expenses.wash_payment_id`) and takes the money in one transaction. `AMOUNT_CHANGED` when `expected_amount` differs, `NOTHING_TO_PAY` when nothing is unpaid |
| GET | `/wash-pay`, `/wash-pay/:id` | payments (filters employee_id, status); one payment lists the wash records it paid |
| POST | `/wash-pay/:id/void` `{reason}` | money back, the wages are unpaid again; refused (`PAYROLL_PAID`) when a payslip now covers that month |

A wash record whose wages were paid cannot be voided (`WASH_PAID`); the monthly payslip leaves out wages already paid here.

## Payroll (`payroll.manage`)
| Method | Path | Notes |
|---|---|---|
| GET | `/payroll?period=YYYY-MM` | one row per person: wash wages, salary, open advances, net, payslip if paid; plus totals |
| POST | `/payroll/pay` `{employee_id, period, extra_amount?, money_account_id?, paid_on?, note?}` | number `PY-`; account required when net > 0 |
| GET | `/payroll/:id` | payslip with advances |
| POST | `/payroll/:id/void` `{reason}` | voids its expenses, returns the money, frees the advances |
| GET/POST | `/payroll/advances?employee_id&status&open=true` / `{employee_id, advanced_at, amount, money_account_id, note?}` | advance (ເບີກລ່ວງໜ້າ): money out now |
| POST | `/payroll/advances/:id/void` `{reason}` | 409 `ADVANCE_DEDUCTED` once on a payslip |

- gross = wash wages of the month (ACTIVE batches) + monthly_salary + extra. All open advances up to the month end are deducted;
  more advances than gross → 409 `ADVANCE_EXCEEDS`. Paid twice → 409 `PAYROLL_PAID`.
- Paying books gross as expenses `WASH` (wash part) and `PAYROLL` (salary + extra) on the paid date. The advance money already left
  the account, so the account loses only the net. Those expenses can only be voided through the payslip.

## Stock and purchases
| Method | Path | Permission |
|---|---|---|
| GET | `/stock` (tracked active products, `low` when `min_stock > 0` and on hand ≤ min; `low_count`) | stock.view |
| GET | `/stock/movements?product_id&type&date_from&date_to&page&limit` | stock.view |
| POST | `/stock/adjustments` `{mode: OPENING\|COUNT\|DAMAGE, product_id, qty, date?, note?}` | stock.manage |
| GET/POST | `/purchases` `{purchased_at, supplier_id?, category_id, money_account_id, items:[{product_id, qty, unit_cost}], currency?, foreign_amount?, note?}` | purchases.manage |
| GET | `/purchases/:id` (items and the linked expense) | purchases.manage |
| POST | `/purchases/:id/void` `{reason}` | purchases.manage |

- OPENING is once per product (409 `STOCK_OPENING_EXISTS`). COUNT takes the counted quantity and records the difference as ADJUST; no difference writes nothing. DAMAGE needs a note.
- A purchase computes line totals and the total itself, adds tracked items to stock, books one expense (EX number, `purchase_id`) and pays it from the account. The expense can only be voided through the purchase.
- A void takes the stock back out (409 `INSUFFICIENT_STOCK` if it was already used), voids the expense and returns the money.

## Money and expenses
| Method | Path | Permission |
|---|---|---|
| GET | `/money/summary` | money.view |
| GET | `/money/accounts/:id/movements` | money.view |
| POST | `/money/adjustments` `{source: OPENING\|ADJUST, money_account_id, amount, note}` | money.manage |
| GET/POST | `/money/transfers` `{from_account_id, to_account_id, amount}` | money.view / money.manage |
| POST | `/money/transfers/:id/void` `{reason}` | money.manage |
| GET/POST | `/money/cash-counts` `{money_account_id, counted_amount}` | money.view / money.manage |
| GET/POST | `/expenses` `{expense_date, category_id, amount, money_account_id, description, currency?, foreign_amount?}` | expenses.view / expenses.manage |
| GET | `/expenses/:id` | expenses.view |
| POST | `/expenses/:id/void` `{reason}` | expenses.manage |

- No account may go below 0. Enter the opening balance first; OPENING is allowed once, before any other movement.
- A cash count only records the difference. The owner settles it with ADJUST.

## Dashboard and reports (read-only)
| Method | Path | Permission |
|---|---|---|
| GET | `/company` (name, phone, address, logo, receipt footer for slips, tank_deposit_amount for the customer form) | any signed-in user |
| GET | `/reports/dashboard?date=` (tanks out = FILL + WATER with `water`, washed, per-agent pickups, `plant_tanks` pool; `money` only with reports.view: also `by_method {cash, transfer, total, count}` received that day, `owing_today`/`owing_today_bills` unpaid from that day's bills, `received_for {today_bills, old_bills}` what that day's payments paid, `deposit_today` tank deposits on that day's bills; always `channels [{channel, bills}]` and `delivery {empties_returned, skipped [{reason, stops}]}` for that day's runs) | dashboard.view |
| GET | `/reports/sales-summary?date_from=&date_to=` (by day, customer, channel; `received {cash, transfer, total, count}` payments in the range) | reports.view |
| GET | `/reports/receivables` (balance and oldest unpaid bill per customer) | reports.view |
| GET | `/reports/agent-statement?customer_id=&period=YYYY-MM` (opening, pickups, payments, running balance) | reports.view |
| GET | `/reports/profit?date_from=&date_to=` (sales minus ACTIVE expenses by category; `by_day [{date, revenue, expenses, profit}]` every day, revenue by sale_date without opening debts, expenses by expense_date) | reports.profit |
| GET | `/profit-splits?period=YYYY-MM` | investors' split of a month: `collected, deposits, expenses, available, split, left`, active `partners`, `splits` with lines | reports.profit |
| PUT | `/profit-splits/partners` `{partners: [{id?, name, share_bp}]}` the whole list, must total 10000 (`SHARES_NOT_FULL`, `PARTNER_TWICE`); anyone left out becomes inactive | money.adjust |
| POST | `/profit-splits` `{period, split_on, amount, note?, lines: [{partner_id, expected_amount}]}` number `PS-`; each share rounded down to 1,000 kip; the money leaves the accounts by itself, cash first then bank, in one transaction (`SPLIT_OVER`, `AMOUNT_CHANGED`, `SPLIT_TOO_SMALL`, `SPLIT_NO_MONEY`) | money.adjust |
| POST | `/profit-splits/:id/void` `{reason}` money back to the accounts it left | money.adjust |
| GET | `/reports/tanks?date_from=&date_to=` (plant tanks: held per customer now, full tanks on open runs, OUT / RETURN / adjustments in the range; voided bills left out; agents not listed; `pool` = owned (TANK stock) - at customers - on trucks = `at_plant`, `low` under the TANK min_stock, null when no TANK product is tracked) | reports.view |

- Only COMPLETED sales and ACTIVE payments, expenses and batches count. Ranges are at most 1,100 days.
- Wash wages are shown for reference only. They become an expense once payroll is paid.

## Shop details (`settings.manage`)
| Method | Path | Notes |
|---|---|---|
| GET | `/settings/company` | name, phone, address, receipt_footer, wash_rate, debt_alert_days, tank_deposit_amount |
| PATCH | `/settings/company` | any of those fields; name 1-160, wash_rate 0..1,000,000 kip, debt_alert_days 1..3650; blank text becomes null; audited |

The wash rate is copied onto each batch when it is recorded, so a new rate never changes past wages. `GET /company` (slips) stays open to every signed-in user.

## Users (`users.manage`, ADMIN only)
| Method | Path | Notes |
|---|---|---|
| GET | `/users?q=&active=true|false|all` | role and employee included; never the password hash |
| GET | `/roles` | id, code, name |
| POST | `/users` | `{ username, password, role_id, employee_id? }`; username 3-60 `[A-Za-z0-9_.-]`, password 8+ chars and at most 72 bytes; 409 `USERNAME_TAKEN` |
| PATCH | `/users/:id` | `{ role_id?, employee_id?, is_active? }`; 409 `SELF_CHANGE` (own role/status), 409 `LAST_ADMIN`; disabling ends open sessions at once |
| POST | `/users/:id/password` | `{ password }`; audit log records the action, not the hash |
| GET | `/roles/permissions` | `{ permissions, implies, roles: [{ id, code, name, editable, permissions }] }`; ADMIN is not editable and always has all |
| PUT | `/roles/:id/permissions` | `{ permissions: [...] }` replaces the role's list; implied codes are added (`sales.void` → `sales.view`); 409 `ROLE_LOCKED` for ADMIN; applies on the next request |

Accounts are never deleted, only disabled, so audit logs keep their owner.

## Audit notes
- `discount` or any `gift_qty` on `/sales` and `/sales/quote` needs `sales.discount` (403 without it).
- `/auth/login`: 10 wrong passwords per username + IP gives 429 `TOO_MANY_ATTEMPTS` for 15 minutes.
- Integer fields sent as text must be plain digits (`"12"`); `"1e3"` or `"0x10"` is a 400.
- `npm run check:integrity` (read-only) compares every cached balance with its documents; exit code 1 when any differ.
