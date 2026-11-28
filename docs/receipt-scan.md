# หารกัน (HarnKan) — Receipt Scanner Spec

> สถานะ: **Approved** · อัปเดต 2026-11-28 · ได้จากการ grilling session

## 1. เป้าหมาย
เพิ่มฟีเจอร์ถ่ายรูปหรือเลือกรูปใบเสร็จใน Step 2 (โหมดหารตามรายการ) เพื่อดึง **รายการอาหาร + ราคา** อัตโนมัติด้วย **Gemini Vision API**

## 2. การตัดสินใจหลัก & ข้อจำกัด
| หัวข้อ | การตัดสินใจ |
|---|---|
| OCR Engine | **Gemini Vision API** (`gemini-2.5-flash`, REST endpoint ตรงจาก client) |
| API Key | ผู้ใช้กรอกเองในหน้าตั้งค่า (Google AI Studio Free Tier), เก็บใน IndexedDB เท่านั้น, **ห้ามรวมใน Export JSON** |
| ขอบเขตข้อมูล | ดึงเฉพาะ **รายการอาหาร + ราคา** (ไม่แก้ SC / VAT / ส่วนลด) |
| หลายชิ้นในบรรทัดเดียว | รวมเป็น 1 รายการด้วยราคารวมบรรทัดนั้น เช่น `เบียร์สิงห์ (x3)` = `300.00` |
| การรับรูป | `<input type="file" accept="image/*">` (iOS Safari เลือกได้ทั้งกล้องและคลังรูปภาพ) |
| ย่อรูปก่อนส่ง | Canvas resize max dimension `1600px`, JPEG quality `0.85` (ทำงานในเครื่อง) |
| ขั้นตอนตรวจสอบ | แสดง **Bottom Sheet พรีวิว** ให้แก้/ลบรายการก่อนกด **"เพิ่มเข้าบิล"** |

## 3. Data Contract & Response Validation
- Request: `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=<apiKey>`
- `generationConfig.responseMimeType = "application/json"` พร้อม `responseSchema` บังคับคืน `{ items: [{ name: string, price: number }] }`
- Prompt ระบุชัด:
  - คืนเฉพาะรายการอาหาร/เครื่องดื่มและราคารวมของบรรทัดนั้น (รวมจำนวนชิ้นไว้ในชื่อถ้ามากกว่า 1 เช่น `เบียร์ (x3)`)
  - ข้ามบรรทัดสรุปทั้งหมด: Subtotal, Service Charge, VAT, Tax, Discount, Total, Change, Cash, QR/Card
- Parser (`src/domain/receipt.ts` — pure function + Vitest):
  - รับ raw JSON string → validate โครงสร้าง → แปลง `price` (บาท) เป็น `Satang` ด้วย `parseBaht`
  - กรองรายการที่ชื่อว่างหรือราคา `<= 0` ออก
  - คืน `ScannedItem[] = { id, name, unitPrice }[]`

## 4. Error Handling & Edge Cases
- ไม่มี API Key → แสดง Sheet แจ้งเตือนพร้อมปุ่มไปหน้า Settings + ลิงก์ Google AI Studio
- ออฟไลน์ / Network error / Timeout (`30s` AbortController) → แจ้งเตือนภาษาไทย/อังกฤษชัดเจน
- HTTP 400/401/403 (API Key ไม่ถูกต้อง) → แจ้งว่า API Key ไม่ถูกต้อง + ปุ่มไปหน้า Settings
- HTTP 429 (เกินโควต้า) → แจ้งให้ลองใหม่ภายหลัง
- สแกนแล้วไม่พบรายการ (`items.length === 0`) → แจ้งว่าไม่พบรายการอาหารในรูปนี้

## 5. ความปลอดภัย (Security)
- `exportAll()` ใน `src/store/db.ts` ต้อง **strip `geminiApiKey`** ออกจาก `settings` ก่อนส่งออกเป็น JSON
- `importAll()` ต้องคง `geminiApiKey` เดิมในเครื่องไว้ (ไม่ลบหายเมื่อ import backup)
- ช่องกรอก API Key ใน Settings ใช้ `type="password"` (มีปุ่มแสดง/ซ่อน)
