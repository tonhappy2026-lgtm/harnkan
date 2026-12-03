import { parseReceiptResponse, type ScannedItem } from '../domain/receipt'
import type { ScanProvider } from '../domain/types'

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

const OPENTHAI_ENDPOINT = 'https://shy-unit-5b76.tonhappy2016.workers.dev/'
const OPENTHAI_MODEL = 'openthai2.0'
const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.0-flash', 'gemini-2.5-flash']
const MAX_DIMENSION = 1280
const TIMEOUT_MS = 45_000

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
    // Fall through to raw file upload
  } finally {
    URL.revokeObjectURL(objectUrl)
  }

  return { mimeType: file.type || 'image/jpeg', data: await blobToBase64(file) }
}

const PROMPT = `อ่านรูปใบเสร็จร้านอาหารนี้ และดึงเฉพาะรายการอาหารและเครื่องดื่มพร้อมราคาออกมาเป็น JSON เท่านั้น
กฎ:
1. ตอบกลับเป็น JSON รูปแบบเดียวเท่านั้น: {"items":[{"name":"ชื่อเมนู","price":120.00}]} ห้ามมีข้อความอื่นประกอบ
2. "price" ต้องเป็นราคารวมของบรรทัดนั้น (ตัวเลขบาท เช่น 285.50)
3. ถ้าบรรทัดนั้นมีจำนวนมากกว่า 1 ชิ้น (เช่น "เบียร์ x3 300") ให้รวมเป็น 1 รายการโดยใส่จำนวนไว้ในชื่อ เช่น "เบียร์ (x3)" และใช้ราคารวมของบรรทัดนั้น (300)
4. ไม่ต้องรวมบรรทัดสรุปยอด: Subtotal, Service Charge, VAT, ภาษี, ส่วนลด, Total, ยอดรวม, เงินสด, เงินทอน, PromptPay, บัตรเครดิต`

function extractApiMessage(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string }
    if (typeof parsed.error === 'string') return parsed.error
    if (parsed.error?.message) return parsed.error.message
    if (parsed.message) return parsed.message
  } catch {
    // ignore
  }
  return bodyText.slice(0, 140)
}

async function scanWithOpenThai(
  key: string,
  mimeType: string,
  data: string,
  signal: AbortSignal,
  proxyUrl?: string,
): Promise<ScannedItem[]> {
  const endpoint = proxyUrl?.trim() || OPENTHAI_ENDPOINT
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: key,
    },
    signal,
    body: JSON.stringify({
      model: OPENTHAI_MODEL,
      temperature: 0,
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: PROMPT },
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${data}` } },
          ],
        },
      ],
    }),
  })

  const bodyText = await res.text()
  if (res.status === 401 || res.status === 403) {
    throw new ReceiptScanError('invalid-key', extractApiMessage(bodyText))
  }
  if (res.status === 429 || res.status === 503) {
    throw new ReceiptScanError('rate-limit', extractApiMessage(bodyText))
  }
  if (!res.ok) {
    throw new ReceiptScanError('network', `HTTP ${res.status}: ${extractApiMessage(bodyText)}`)
  }

  const json = JSON.parse(bodyText) as {
    choices?: { message?: { content?: string } }[]
  }
  const text = json.choices?.[0]?.message?.content ?? ''
  const items = parseReceiptResponse(text)
  if (items.length === 0) throw new ReceiptScanError('empty')
  return items
}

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
    return candidates.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  } catch {
    return []
  }
}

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

async function scanWithGemini(
  key: string,
  mimeType: string,
  data: string,
  signal: AbortSignal,
): Promise<ScannedItem[]> {
  let lastStatus = 0
  let lastDetail = ''
  const tried = new Set<string>()
  const queue = [...GEMINI_MODELS]
  let discovered = false

  while (queue.length > 0) {
    const model = queue.shift()!
    if (tried.has(model)) continue
    tried.add(model)

    const { status, bodyText } = await callGeminiModel(model, key, mimeType, data, signal)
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
        const dynamic = await discoverFlashModels(key, signal)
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
}

export async function scanReceiptImage(
  file: File,
  apiKey: string,
  provider: ScanProvider = 'openthai',
  openThaiProxyUrl?: string,
): Promise<ScannedItem[]> {
  const key = apiKey.trim()
  const hasWorkerProxy = provider === 'openthai' && Boolean(openThaiProxyUrl?.trim() || OPENTHAI_ENDPOINT)
  if (!key && !hasWorkerProxy) throw new ReceiptScanError('missing-key')

  const { mimeType, data } = await fileToBase64Jpeg(file)
  if (!data) throw new ReceiptScanError('network', 'empty-image-data')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    if (provider === 'openthai') {
      return await scanWithOpenThai(key, mimeType, data, controller.signal, openThaiProxyUrl)
    }
    return await scanWithGemini(key, mimeType, data, controller.signal)
  } catch (err) {
    if (err instanceof ReceiptScanError) throw err
    if (err instanceof DOMException && err.name === 'AbortError') throw new ReceiptScanError('timeout')
    const msg = err instanceof Error ? err.message : String(err)
    throw new ReceiptScanError('network', msg)
  } finally {
    clearTimeout(timer)
  }
}
