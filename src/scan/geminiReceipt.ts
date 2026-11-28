import { parseReceiptResponse, type ScannedItem } from '../domain/receipt'

export type ScanErrorCode = 'missing-key' | 'invalid-key' | 'rate-limit' | 'timeout' | 'network' | 'empty'

export class ReceiptScanError extends Error {
  readonly code: ScanErrorCode
  constructor(code: ScanErrorCode) {
    super(code)
    this.code = code
  }
}

const GEMINI_MODEL = 'gemini-2.5-flash'
const MAX_DIMENSION = 1600
const TIMEOUT_MS = 30_000

async function fileToBase64Jpeg(file: File): Promise<{ mimeType: string; data: string }> {
  // Resize on Canvas to keep uploads fast and lightweight on mobile networks.
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('read-failed'))
      reader.readAsDataURL(file)
    })

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('img-load-failed'))
      el.src = dataUrl
    })

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width || 1, img.height || 1))
    const w = Math.max(1, Math.round(img.width * scale))
    const h = Math.max(1, Math.round(img.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h)
      const resized = canvas.toDataURL('image/jpeg', 0.85)
      const base64 = resized.split(',')[1]
      if (base64) return { mimeType: 'image/jpeg', data: base64 }
    }
    return { mimeType: file.type || 'image/jpeg', data: dataUrl.split(',')[1] ?? '' }
  } catch {
    // Fallback: send original file bytes if canvas decoding fails (e.g. unsupported format)
    const buf = await file.arrayBuffer()
    let binary = ''
    const bytes = new Uint8Array(buf)
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    return { mimeType: file.type || 'image/jpeg', data: btoa(binary) }
  }
}

const PROMPT = `Extract ONLY the ordered food and drink line items from this restaurant receipt image.
Rules:
1. Return JSON matching the schema: { "items": [{ "name": string, "price": number }] }.
2. "price" must be the total line price in Thai Baht (number, e.g. 285.50).
3. If a line has quantity > 1 (e.g. "Beer x3 300"), keep it as ONE item with quantity in the name (e.g. "Beer (x3)") and the total line price (300).
4. EXCLUDE all summary/tax/payment lines: Subtotal, Service Charge, VAT, Tax, Discount, Rounding, Total, Grand Total, Cash, Change, PromptPay, Credit Card.
5. Keep item names in their original language (Thai or English), clean and concise.`

export async function scanReceiptImage(file: File, apiKey: string): Promise<ScannedItem[]> {
  const key = apiKey.trim()
  if (!key) throw new ReceiptScanError('missing-key')

  const { mimeType, data } = await fileToBase64Jpeg(file)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data } }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              items: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    name: { type: 'STRING' },
                    price: { type: 'NUMBER' },
                  },
                  required: ['name', 'price'],
                },
              },
            },
            required: ['items'],
          },
        },
      }),
    })

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new ReceiptScanError('invalid-key')
    }
    if (res.status === 429) {
      throw new ReceiptScanError('rate-limit')
    }
    if (!res.ok) {
      throw new ReceiptScanError('network')
    }

    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    const items = parseReceiptResponse(text)
    if (items.length === 0) throw new ReceiptScanError('empty')
    return items
  } catch (err) {
    if (err instanceof ReceiptScanError) throw err
    if (err instanceof DOMException && err.name === 'AbortError') throw new ReceiptScanError('timeout')
    throw new ReceiptScanError('network')
  } finally {
    clearTimeout(timer)
  }
}
