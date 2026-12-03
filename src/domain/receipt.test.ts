import { describe, expect, test } from 'vitest'
import { parseReceiptResponse } from './receipt'

describe('parseReceiptResponse', () => {
  test('parses valid Gemini JSON response to satang items', () => {
    const raw = JSON.stringify({
      items: [
        { name: 'หมูกระทะชุดใหญ่', price: 450 },
        { name: 'เบียร์สิงห์ (x3)', price: 285.5 },
        { name: 'น้ำแข็ง', price: '40.00' },
      ],
    })
    const items = parseReceiptResponse(raw)
    expect(items.map(({ name, unitPrice }) => ({ name, unitPrice }))).toEqual([
      { name: 'หมูกระทะชุดใหญ่', unitPrice: 45000 },
      { name: 'เบียร์สิงห์ (x3)', unitPrice: 28550 },
      { name: 'น้ำแข็ง', unitPrice: 4000 },
    ])
  })

  test('strips markdown code fences and surrounding prose/think tags', () => {
    const raw = '<think>reading receipt</think>\nนี่คือรายการ:\n```json\n{"items":[{"name":"ส้มตำ","price":80}]}\n```'
    const items = parseReceiptResponse(raw)
    expect(items).toHaveLength(1)
    expect(items[0].name).toBe('ส้มตำ')
    expect(items[0].unitPrice).toBe(8000)
  })

  test('filters out empty names, zero/negative prices, and malformed entries', () => {
    const raw = JSON.stringify({
      items: [
        { name: '', price: 100 },
        { name: 'ฟรี', price: 0 },
        { name: 'ส่วนลด', price: -50 },
        { name: 'ข้าวเปล่า', price: 'abc' },
        null,
        { name: 'ต้มยำกุ้ง', price: 220 },
      ],
    })
    const items = parseReceiptResponse(raw)
    expect(items).toHaveLength(1)
    expect(items[0].name).toBe('ต้มยำกุ้ง')
  })

  test('returns empty array on invalid JSON or wrong shape', () => {
    expect(parseReceiptResponse('')).toEqual([])
    expect(parseReceiptResponse('not json')).toEqual([])
    expect(parseReceiptResponse('{"foo":1}')).toEqual([])
  })
})
