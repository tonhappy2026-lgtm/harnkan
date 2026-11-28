import { parseReceiptResponse, type ScannedItem } from '../domain/receipt'

export type ScanErrorCode = 'missing-key' | 'invalid-key' | 'rate-limit' | 'timeout' | 'network' | 'empty'

export class ReceiptScanError extends Error {
  readonly code: ScanErrorCode
  readonly detail?: string
  constructor(code: ScanErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code)
    this.code = code
    this.detail = detail
  }
}

const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.0-flash', 'gemini-2.5-flash']
const MAX_DIMENSION = 1280
const TIMEOUT_MS = 35_000

async function discoverFlashModels(key: string, signal: AbortSignal): Promise<string[]> {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, {
      signal,
    })
    if (!res.ok) return []
    const json = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[]
    }
    const candidates = (json.models ?? [])
      .filter((m) => m.name && m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => m.name!.replace(/^models\//, ''))
      .filter((name) => /flash/i.test(name) && !/embedding|tts|audio|live|thinking/i.test(name))
    // Prefer newest version numbers first
    return candidates.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  } catch {
    return []
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = String(reader.result ?? '')
      const comma = res.indexOf(',')
      resolve(comma >= 0 ? res.slice(comma + 1) : res)
    }
    reader.onerror = () => reject(new Error('blob-read-failed'))
    reader.readAsDataURL(blob)
  })
}

async function fileToBase64Jpeg(file: File): Promise<{ mimeType: string; data: string }> {
  // Use ObjectURL + Canvas to resize cleanly without blowing up iOS Safari memory on 12-48MP camera photos.
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('img-decode-failed'))
      el.src = objectUrl
    })

    const w0 = img.naturalWidth || img.width || 1
    const h0 = img.naturalHeight || img.height || 1
    const scale = Math.min(1, MAX_DIMENSION / Math.max(w0, h0))
    const w = Math.max(1, Math.round(w0 * scale))
    const h = Math.max(1, Math.round(h0 * scale))

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h)
      const jpegBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
      if (jpegBlob && jpegBlob.size > 0) {
        return { mimeType: 'image/jpeg', data: await blobToBase64(jpegBlob) }
      }
    }
  } catch {
    // Fall through to raw file upload (e.g. if HEIC decoding fails in canvas)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }

  return { mimeType: file.type || 'image/jpeg', data: await blobToBase64(file) }
}

const PROMPT = `Extract ONLY the ordered food and drink line items from this restaurant receipt image.
Rules:
1. Return JSON matching the schema: { "items": [{ "name": string, "price": number }] }.
2. "price" must be the total line price in Thai Baht (number, e.g. 285.50).
3. If a line has quantity > 1 (e.g. "Beer x3 300"), keep it as ONE item with quantity in the name (e.g. "Beer (x3)") and the total line price (300).
4. EXCLUDE all summary/tax/payment lines: Subtotal, Service Charge, VAT, Tax, Discount, Rounding, Total, Grand Total, Cash, Change, PromptPay, Credit Card.
5. Keep item names in their original language (Thai or English), clean and concise.`

async function callGeminiModel(
  model: string,
  key: string,
  mimeType: string,
  data: string,
  signal: AbortSignal,
): Promise<{ status: number; bodyText: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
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
  const bodyText = await res.text()
  return { status: res.status, bodyText }
}

function extractApiMessage(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } }
    if (parsed.error?.message) return parsed.error.message
  } catch {
    // ignore
  }
  return bodyText.slice(0, 120)
}

export async function scanReceiptImage(file: File, apiKey: string): Promise<ScannedItem[]> {
  const key = apiKey.trim()
  if (!key) throw new ReceiptScanError('missing-key')

  const { mimeType, data } = await fileToBase64Jpeg(file)
  if (!data) throw new ReceiptScanError('network', 'empty-image-data')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    let lastStatus = 0
    let lastDetail = ''
    const tried = new Set<string>()
    const queue = [...GEMINI_MODELS]
    let discovered = false

    while (queue.length > 0) {
      const model = queue.shift()!
      if (tried.has(model)) continue
      tried.add(model)

      const { status, bodyText } = await callGeminiModel(model, key, mimeType, data, controller.signal)
      if (status === 200) {
        const json = JSON.parse(bodyText) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[]
        }
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
        const items = parseReceiptResponse(text)
        if (items.length === 0) throw new ReceiptScanError('empty')
        return items
      }

      lastStatus = status
      lastDetail = extractApiMessage(bodyText)

      if (status === 404 || status === 503 || status === 429) {
        if (!discovered && queue.length === 0) {
          discovered = true
          const dynamic = await discoverFlashModels(key, controller.signal)
          for (const m of dynamic) {
            if (!tried.has(m)) queue.push(m)
          }
        }
        continue
      }
      if (status === 401 || status === 403 || (status === 400 && /api.?key/i.test(lastDetail))) {
        throw new ReceiptScanError('invalid-key', lastDetail)
      }
      throw new ReceiptScanError('network', `HTTP ${status}: ${lastDetail}`)
    }

    if (lastStatus === 429 || lastStatus === 503) {
      throw new ReceiptScanError('rate-limit', lastDetail)
    }
    throw new ReceiptScanError('network', `HTTP ${lastStatus}: ${lastDetail}`)
  } catch (err) {
    if (err instanceof ReceiptScanError) throw err
    if (err instanceof DOMException && err.name === 'AbortError') throw new ReceiptScanError('timeout')
    const msg = err instanceof Error ? err.message : String(err)
    throw new ReceiptScanError('network', msg)
  } finally {
    clearTimeout(timer)
  }
}
