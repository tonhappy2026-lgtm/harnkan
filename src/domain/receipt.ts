import { uid } from './factory'
import { parseBaht, type Satang } from './money'

export interface ScannedItem {
  id: string
  name: string
  unitPrice: Satang
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Extract first {...} or [...] block if the model included surrounding prose or reasoning
    const objStart = text.indexOf('{')
    const objEnd = text.lastIndexOf('}')
    if (objStart >= 0 && objEnd > objStart) {
      try {
        return JSON.parse(text.slice(objStart, objEnd + 1))
      } catch {
        // fall through
      }
    }
    const arrStart = text.indexOf('[')
    const arrEnd = text.lastIndexOf(']')
    if (arrStart >= 0 && arrEnd > arrStart) {
      try {
        return JSON.parse(text.slice(arrStart, arrEnd + 1))
      } catch {
        // fall through
      }
    }
    return null
  }
}

/**
 * Parse and sanitize JSON text returned by Vision APIs (OpenThai / Gemini) into valid food items.
 * Accepts `{ items: [{ name, price }] }` (strips markdown fences and surrounding prose).
 */
export function parseReceiptResponse(raw: string): ScannedItem[] {
  const cleaned = raw
    .trim()
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!cleaned) return []

  const data = tryParseJson(cleaned)
  if (!data) return []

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
