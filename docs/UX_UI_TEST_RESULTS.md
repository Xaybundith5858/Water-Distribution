# UX/UI Test Results (round 33, 2026-12-11, before fixes)

ຊຸດທົດສອບ: backend + frontend/dist ພອດ 3221, `water_plant_test` (ສ້າງໃໝ່ດ້ວຍ `npm test` ແລ້ວໃສ່ຂໍ້ມູນຕົວຢ່າງ `docs/manual/sample-data.js`)
ກ່ອນກວດ: `npm test` 150/150, `npm run build` ຜ່ານ
ທຸກການກວດ: ອ່ານຢ່າງດຽວ (guard ຕັດທຸກ request ທີ່ບໍ່ແມ່ນ GET); ຖານຈິງ `water_plant` ບໍ່ໄດ້ແຕະ

## 1. Responsive (ADMIN; OFFICE ແລະ STAFF ຮູບແບບດຽວກັນ)

| ຂະໜາດ | ລົ້ນໜ້າ | ປຸ່ມ < 24 | 24–40 | 40–44 | contrast ຜິດ | ຂໍ້ຄວາມຖືກຕັດ | console error | request ລົ້ມ |
|---|---|---|---|---|---|---|---|---|
| 1920×1080 | 0 | 0 | 754 (ຄອມ ປົກກະຕິ) | 120 | 0 | 4 | 0 | 0 |
| 1440×900 | 0 | 0 | 754 | 120 | 0 | 4 | 0 | 0 |
| 1366×768 | 0 | 0 | 754 | 120 | 0 | 4 | 0 | 0 |
| 768×1024 | 0 | 0 | 389 | 147 | 0 | 4 | 0 | 0 |
| 390×844 | 0 | 0 | 4 | 388 | 0 | 4 | 0 | 0 |
| 375×812 | 0 | 0 | 4 | 388 | 0 | 4 | 0 | 0 |

- ລວມ 510 ການໂຫຼດ: ADMIN 29 route × 6, OFFICE 28 × 6 (16 URL ທີ່ມີສິດ), STAFF 28 × 6 (10 URL; ທີ່ເຫຼືອໄປ `/forbidden` ຖືກຕ້ອງ)
- ຂໍ້ຄວາມຖືກຕັດ 4 = ⓘ ໃນ KpiCard ທັງ 4 ບັດ (`KpiCard.vue:66-70`)
- 40–44px ໃນມືຖື = ມາດຕະຖານ 40px ຂອງໂປຣເຈັກ (ປຸ່ມແຖວ, ປຸ່ມເພີ່ມ, ພາສາ, `tel:`)
- 24–40px ໃນມືຖື 4 ຈຸດ: ປຸ່ມແກ້ສະຖານທີ່ 32px (`PlacesPanel.vue:33`) + ລູກສອນ dropdown ຂອງ Vuetify (false positive)
- STAFF: 404 ທີ່ `/print/sale/262` ຖືກຕ້ອງຕາມສິດ (ເຫັນແຕ່ບິນຕົນເອງ) ໜ້າສະແດງຂໍ້ຄວາມ

## 2. Accessibility

| ກວດ | ຜົນ |
|---|---|
| contrast ຂໍ້ຄວາມ (4.5 / 3 ໃຫຍ່) | ຜິດ 0 |
| contrast ໄອຄອນ (3) | ຜິດ 0 |
| ລຳດັບຫົວຂໍ້ / h1 ທຸກໜ້າ | ຖືກ |
| ຮູບບໍ່ມີ alt / ຊ່ອງບໍ່ມີ label | 0 / 0 |
| skip link | ໃຊ້ໄດ້ |
| Tab ໃນ 1366 | skip → sidebar ຕາມລຳດັບ → ພາສາ; ກອບ teal 2px ຊັດ |
| Tab ໃນ 390 | ຫຼັງຕົວກອງ focus ຕົກໄປ body; ບັດຂາຍ/ຮັບເງິນເຂົ້າດ້ວຍແປ້ນບໍ່ໄດ້ |
| ແຖວຕາຕະລາງ (ຂາຍ ຮັບເງິນ ຖ້ຽວ ລ້າງ ຊື້ເຂົ້າ ຮັບຕຸກ) | tabIndex −1 ເປີດດ້ວຍແປ້ນບໍ່ໄດ້ (**P1**) |
| ຟອມຂາຍໃໝ່ | focus ຊ່ອງທຳອິດ, ກັກ focus (0/40 Tab ອອກ), Shift+Tab ໄດ້, Esc ປິດ, `role=dialog` + `aria-modal` |
| ຫຼັງປິດ dialog | focus ໄປ body (P2) |
| `v-btn` focus | ມີແຕ່ເງົາເທົາອ່ອນ (P2) |
| screen reader ຈິງ | ບໍ່ໄດ້ກວດ |

## 3. Performance (ເວລາຮອດ networkidle ສະເລ່ຍ 6 ຈໍ, ແລ່ນຂະໜານໃນເຄື່ອງດຽວ: ໃຊ້ທຽບກັນເທົ່ານັ້ນ)

| Route | ເວລາ | DOM |
|---|---|---|
| `/reports?tab=statement` | 2.23 s (ສູງສຸດ 4.55 s) | 541 |
| `/login` | 2.10 s | 126 |
| `/sales` | 1.99 s | 1,324 |
| `/expenses` | 1.75 s | 553 |
| `/reports?tab=profit` | 1.69 s | 445 |
| `/settings?tab=roles` | — | 3,242 (ໜັກສຸດ: ທຸກແທັບ mount 8 ຕາຕະລາງ) |

## 4. Detector (impeccable)

- source: 103 ໄຟລ໌, 1 ຂໍ້ (`.stored-missing` ແຖບຊ້າຍ ທີ່ເຈົ້າຂອງອະນຸມັດ = false positive)
- rendered: 171 ຄັ້ງ 8 ປະເພດ ທັງໝົດເປັນ false positive ທີ່ຮູ້ແລ້ວ (gradient ໂລໂກ້, ໃບບິນ 80mm, ລາຍເສັ້ນຂາດທຶນ, ລູກສອນ dropdown, spacing ຂອງ Vuetify) ຫຼືຄຳແນະນຳດ້ານຕົວອັກສອນ

## 5. Workflow (ຂັບໜ້າຈໍຈິງ ນັບແຕະຮອດປຸ່ມບັນທຶກ)

ເບິ່ງ `docs/UX_UI_AUDIT_REPORT.md` ຂໍ້ 5; ສະເລ່ຍ 70/100

## 6. ສິ່ງທີ່ຍັງບໍ່ໄດ້ທົດສອບ

- ການບັນທຶກຈິງ (ຖືກ guard ຕັດ): ລາຄາ/ຍອດຈາກ `POST /sales/quote`, ຕຸກແຖມ, TankSwap, PayAmount, ConfirmMoney, toast ຫຼັງບັນທຶກ, ຍົກເລີກ, ດາວໂຫຼດ Excel/PDF, ພິມ 80mm
- ຂໍ້ຄວາມລະຫັດຜິດໃນໜ້າເຂົ້າລະບົບ
- ພາສາໄທ ແລະອັງກິດ (ຮອບນີ້ກວດລາວ)
- screen reader, ແສງແດດ, ການໃຊ້ມືດຽວຈິງ

## 7. After (ຫຼັງແກ້)

ຈະເຕີມຫຼັງເຈົ້າຂອງອະນຸມັດແຜນ ແລະແກ້ແລ້ວ
