import { uid } from './factory'
import { parseBaht, type Satang } from './money'

export interface ScannedItem {
  id: string
  name: string
  unitPrice: Satang
}

/**
 * Parse and sanitize the JSON text returned by Gemini Vision API into valid food items.
 * Accepts `{ items: [{ name, price }] }` (also strips accidental markdown fences).
 */
export function parseReceiptResponse(raw: string): ScannedItem[] {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!cleaned) return []

  let data: unknown
  try {
    data = JSON.parse(cleaned)
  } catch {
    return []
  }

  const list =
    Array.isArray(data)
      ? data
      : typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items)
        ? (data as { items: unknown[] }).items
        : null
  if (!list) return []

  const results: ScannedItem[] = []
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) continue
    const rec = entry as { name?: unknown; price?: unknown }
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    if (!name) continue

    let unitPrice: Satang | null = null
    if (typeof rec.price === 'number' && Number.isFinite(rec.price) && rec.price > 0) {
      unitPrice = Math.round(rec.price * 100)
    } else if (typeof rec.price === 'string') {
      unitPrice = parseBaht(rec.price)
    }
    if (unitPrice === null || unitPrice <= 0) continue

    results.push({ id: uid(), name, unitPrice })
  }
  return results
}
