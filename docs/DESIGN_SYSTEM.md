# Design System

Token ทั้งหมดอยู่ที่ `frontend/src/styles/tokens.css` ไฟล์เดียว สีธีม Vuetify ใน `frontend/src/plugins/vuetify.js` ใช้ค่าเดียวกัน

## สี (ธุรกิจน้ำ: กรมท่า + น้ำเงินสงบ)
| token | ค่า | ใช้ |
|---|---|---|
| `--c-primary` | #1d4f91 | ปุ่มหลัก, เมนูที่เลือก, ลิงก์ |
| `--c-primary-soft` | #e8f0fa | พื้นเมนูที่เลือก, วงไอคอน empty state |
| `--c-navy` | #13294b | หัวข้อหน้า |
| `--c-bg` / `--c-surface` | #f5f7fa / #ffffff | พื้นหน้า / การ์ด |
| `--c-border` | #e3e8ef | เส้นการ์ด, sidebar, topbar |
| `--c-text` / `--c-text-muted` | #1f2937 / #64748b | ตัวอักษร |
| success / warning / error | #1f7a4d / #b7791f / #c0392b | สถานะ ใช้แบบ tonal ไม่ทาสีเข้มทั้งแถบ |

## ตัวอักษร
- ฟอนต์: `Phetsarath OT` → `Noto Sans Lao` → `Noto Sans Thai` → system
- 5 ขนาด: 12 / 13 / 15 / 18 / 24 px
- line-height 1.7 สำหรับสระลาวซ้อน; ภาษาลาวไม่ใช้ตัวหนาเกิน 600

## ระยะห่าง รัศมี เงา
- ระยะฐาน 4: 4, 8, 12, 16, 24, 32
- รัศมี 2 ค่า: 6 (ปุ่ม, เมนู) และ 10 (การ์ด)
- เงาเฉพาะ overlay (menu, dialog); การ์ดใช้เส้นขอบแทนเงา

## Layout
- Sidebar 248px ถาวรที่ ≥960px, เป็น drawer ต่ำกว่านั้น; กลุ่มเมนู: ວຽກປະຈຳວັນ / ການເງິນ / ລະບົບ แสดงเฉพาะเมนูที่มีสิทธิ์
- Topbar 60px: ชื่อหน้า, สลับภาษา, เมนูผู้ใช้
- เนื้อหา padding 24px (16px บนมือถือ) ไม่จำกัดความกว้างบนจอใหญ่

## Component กลาง
- `EmptyState` ไอคอนในวงกลมอ่อน + หัวข้อ + คำอธิบาย + ปุ่ม (slot)
- `LanguageSwitcher` ລາວ / ไทย / EN จำค่าใน localStorage (ปลอดภัยเมื่อ storage ถูกบล็อก)
- ค่าเริ่มต้น Vuetify: ปุ่มไม่มีเงา ไม่ตัวพิมพ์ใหญ่; ช่องกรอก outlined comfortable; การ์ดมีขอบไม่มีเงา

## กฎ
- ปุ่มหลักหนึ่งปุ่มต่อพื้นที่; ปุ่มในแถวตารางใช้ variant text
- ไม่มีข้อมูล = empty state ไม่แสดงเลข 0 หรือตัวเลขสมมติ
- วันที่ภาษาลาวใช้ `utils/date.js` (Chromium ไม่มีข้อมูล locale ลาว)
