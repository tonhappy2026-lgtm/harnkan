# หารกัน (HarnKan) — UI & Typography Design Spec

> สถานะ: **Approved** · อัปเดต 2026-11-28 · ได้จากการ grilling session

## 1. ทิศทางภาพรวม (Visual Direction)
- **บุคลิก:** สดใส ทันสมัย สไตล์แอพการเงินไทย (MAKE by KBank / Splitwise) — มี Avatar วงกลมสีประจำตัว, การ์ดขอบมน, ลำดับความสำคัญตัวเลขชัด
- **สีหลัก (Brand Accent):** **ม่วงคราม / Indigo**
  - Light mode: `--tint: #4F46E5`, `--tint-soft: rgba(79, 70, 229, 0.10)`, `--bg: #F5F6FA`, `--group: #FFFFFF`
  - Dark mode (`prefers-color-scheme: dark`): `--tint: #818CF8`, `--tint-soft: rgba(129, 140, 248, 0.16)`, `--bg: #0B0D14`, `--group: #161925`
  - สถานะ: เขียวจ่ายแล้ว `#10B981` / `#34D399`, แดงลบ `#EF4444` / `#F87171`, ส้มเตือน/ดาว `#F59E0B`
- **Avatar ประจำตัวคน:** วงกลม `28px` แสดงตัวอักษรแรกของชื่อ + พื้นหลังสีพาสเทล 8 สี (คำนวณแบบ deterministic จากชื่อ/id)

## 2. Typography & Density (กระชับ เห็นหลายรายการต่อจอ)
- **Root font:** `15px` (ลดความเทอะทะจาก 17px), line-height `1.35`
- **Scale:**
  - Large page title: `24px` (700)
  - Navbar title: `16px` (600)
  - Body / cell label: `15px` (500)
  - Secondary / hint / section header: `12px`
  - Inputs (`<input>`): **`16px` เสมอ** (กฎ iOS Safari ป้องกัน auto-zoom)
  - Hero amounts (ยอดรวม / ยอดโอน): `20px–22px` (700, `tabular-nums`)
- **Spacing:**
  - Page horizontal padding: `12px`, max-width `560px`
  - Section gap: `14px` (เดิม `24px`), card radius `14px`, soft shadow
  - Standard cell: `min-height: 44px`, `padding: 6px 12px`, `gap: 8px`

## 3. การปรับแต่ละหน้าจอ

### 3.1 Stepper (หน้าแก้ไขบิล)
- แถบ 3 ขั้นแบบ Pill กระชับ (`padding: 7px 6px`, `font-size: 13px`) แสดงตัวเลขในวงกลมเล็ก

### 3.2 Step 1 — ใครไปบ้าง (`PeopleSection`)
- แถวคนแสดง: ปุ่มดาว `★` (compact) + **Avatar สีประจำตัว** + ชื่อ + ปุ่มลบ `✕`
- สวิตช์ "มีหลายคนออกเงินไปก่อน" คงเดิม (ซ่อนช่องกรอกเงินเมื่อปิด)

### 3.3 Step 2 — กินอะไร (`ItemsSection` + `ChargesSection`)
- **รายการอาหาร (Compact Card):**
  - แถวเดียวกระชับ: `[ชื่อเมนู]` + `[ราคา]` + ปุ่ม `[ลบ]`
  - แถวล่างเล็ก (`font-size: 12px`): ป้ายสรุปคนกินเป็นปุ่มเม็ดยา เช่น `ทุกคน ▾` หรือ `ต้น, แนน ▾` (แตะเพื่อเปิด **Bottom Sheet** เลือกคนกินแบบเช็กบ็อกซ์ + ปุ่ม "ทุกคน")
  - ช่วยให้เห็นรายการอาหารได้ **5–7 รายการพร้อมกัน** บนจอ iPhone โดยไม่ต้องเลื่อนเยอะ
- **ค่าบริการ / ภาษี / ส่วนลด (`ChargesSection`):**
  - ค่าเริ่มต้น **ยุบเหลือ 1 แถวสรุป**: แสดง `SC 10% · VAT 7%` (หรือ `ไม่มีค่าบริการเพิ่ม`) + ปุ่ม `แก้ไข ▾`
  - แตะเพื่อขยายดูสวิตช์ SC / VAT / ราคารวม VAT แล้ว / ส่วนลด ทั้งหมด

### 3.4 Step 3 — สรุปผล (`SummaryPage`)
- การ์ด **สรุปการโอนเงิน (ใครโอนให้ใคร)** เด่นสุดด้านบน: ติ๊กจ่ายแล้ว + Avatar/ชื่อคู่โอน + ยอดเงินสี Indigo/ขาวตัวใหญ่ + ยอดค้างจ่าย
- ปุ่มแชร์ 2 ปุ่ม (`คัดลอกข้อความ` + `แชร์รูป`) ขนาดกำลังดี
- การ์ด **แชร์รูป (PNG)**: หัวการ์ดไล่สี Indigo สไตล์สลิปแอพการเงิน สวยงามพร้อมส่ง LINE

### 3.5 PWA Theme & Icons
- อัปเดต `theme-color` ใน `index.html` และ `vite.config.ts` เป็น Indigo `#4F46E5` และพื้นหลัง `#F5F6FA`
- อัปเดตไอคอนใน `public/icons/*.png` เป็นพื้นสี Indigo `#4F46E5`
