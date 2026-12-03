import { useEffect, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { newItem } from '../../domain/factory'
import { formatBaht, parseBaht, type Satang } from '../../domain/money'
import type { ScannedItem } from '../../domain/receipt'
import type { Bill, Item, Person, ScanProvider } from '../../domain/types'
import { useT } from '../../i18n'
import { ReceiptScanError, scanReceiptImage } from '../../scan/geminiReceipt'
import { getSettings } from '../../store/db'
import { Avatar, Button, Section, Sheet } from '../../ui/kit'

function MoneyInput({
  satang,
  placeholder,
  ariaLabel,
  onChange,
}: {
  satang: Satang
  placeholder?: string
  ariaLabel?: string
  onChange: (s: Satang) => void
}) {
  const [text, setText] = useState(() => (satang > 0 ? (satang / 100).toString() : ''))
  return (
    <input
      className="input input-num input-box"
      inputMode="decimal"
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const v = e.target.value
        setText(v)
        if (!v.trim()) {
          onChange(0)
          return
        }
        const parsed = parseBaht(v)
        if (parsed !== null) onChange(parsed)
      }}
      onBlur={() => {
        setText(satang > 0 ? formatBaht(satang).replace(/\.00$/, '') : '')
      }}
    />
  )
}

export function ItemsSection({ bill, onChange }: { bill: Bill; onChange: (patch: Partial<Bill>) => void }) {
  const t = useT()
  const nav = useNavigate()
  const [editingItemId, setEditingItemId] = useState<string | null>(null)
  const [scanProvider, setScanProvider] = useState<ScanProvider>('openthai')
  const [apiKey, setApiKey] = useState<string>('')
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [needKeyOpen, setNeedKeyOpen] = useState(false)
  const [previewItems, setPreviewItems] = useState<ScannedItem[] | null>(null)

  useEffect(() => {
    getSettings().then((s) => {
      const p: ScanProvider = s.scanProvider ?? 'openthai'
      setScanProvider(p)
      // OpenThai via Worker proxy can use Cloudflare Secret even when local key is empty
      const hasReady = p === 'openthai' ? Boolean(s.openThaiApiKey?.trim() || s.openThaiProxyUrl?.trim()) : Boolean(s.geminiApiKey?.trim())
      setApiKey(hasReady ? (p === 'openthai' ? s.openThaiApiKey?.trim() || 'worker-secret' : s.geminiApiKey?.trim() || '') : '')
    })
  }, [])

  if (bill.mode === 'equal') {
    return (
      <Section header={t('editor.amount')}>
        <div className="cell">
          <span className="cell-label">{t('editor.amount')}</span>
          <MoneyInput
            satang={bill.equalTotal}
            placeholder="0.00"
            ariaLabel={t('editor.amount')}
            onChange={(equalTotal) => onChange({ equalTotal })}
          />
        </div>
      </Section>
    )
  }

  function updateItem(id: string, patch: Partial<Item>) {
    onChange({
      items: bill.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    })
  }

  function removeItem(id: string) {
    if (editingItemId === id) setEditingItemId(null)
    onChange({ items: bill.items.filter((it) => it.id !== id) })
  }

  function toggleConsumer(item: Item, personId: string) {
    const allIds = bill.people.map((p) => p.id)
    const current = item.consumerIds.length === 0 ? allIds : item.consumerIds.filter((id) => allIds.includes(id))
    const exists = current.includes(personId)
    const next = exists ? current.filter((id) => id !== personId) : [...current, personId]
    if (next.length === 0) return
    const normalized = next.length === allIds.length ? [] : next
    updateItem(item.id, { consumerIds: normalized })
  }

  function activeConsumers(item: Item): { isAll: boolean; people: Person[]; warn: boolean } {
    if (item.consumerIds.length === 0) return { isAll: true, people: bill.people, warn: false }
    const active = bill.people.filter((p) => item.consumerIds.includes(p.id))
    if (active.length === 0) return { isAll: false, people: [], warn: true }
    if (active.length === bill.people.length) return { isAll: true, people: bill.people, warn: false }
    return { isAll: false, people: active, warn: false }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const s = await getSettings()
    const provider: ScanProvider = s.scanProvider ?? scanProvider
    const key = (provider === 'openthai' ? s.openThaiApiKey : s.geminiApiKey)?.trim() ?? ''
    if (!key && provider !== 'openthai') {
      setNeedKeyOpen(true)
      return
    }

    setScanning(true)
    setScanError(null)
    try {
      const items = await scanReceiptImage(file, key, provider, s.openThaiProxyUrl)
      setPreviewItems(items)
    } catch (err) {
      if (err instanceof ReceiptScanError) {
        const suffix = err.detail ? ` (${err.detail})` : ''
        if (err.code === 'missing-key') setNeedKeyOpen(true)
        else if (err.code === 'invalid-key') setScanError(`${t('scan.errInvalidKey')}${suffix}`)
        else if (err.code === 'rate-limit') setScanError(`${t('scan.errRateLimit')}${suffix}`)
        else if (err.code === 'timeout') setScanError(t('scan.errTimeout'))
        else if (err.code === 'empty') setScanError(t('scan.errEmpty'))
        else setScanError(`${t('scan.errNetwork')}${suffix}`)
      } else {
        const msg = err instanceof Error ? err.message : ''
        setScanError(msg ? `${t('scan.errNetwork')} (${msg})` : t('scan.errNetwork'))
      }
    } finally {
      setScanning(false)
    }
  }

  function confirmScannedItems() {
    if (!previewItems || previewItems.length === 0) {
      setPreviewItems(null)
      return
    }
    const added: Item[] = previewItems
      .filter((it) => it.name.trim() && it.unitPrice > 0)
      .map((it) => ({ id: it.id, name: it.name.trim(), unitPrice: it.unitPrice, qty: 1, consumerIds: [] }))
    if (added.length > 0) {
      onChange({ items: [...bill.items, ...added] })
    }
    setPreviewItems(null)
  }

  const editingItem = bill.items.find((it) => it.id === editingItemId) ?? null

  return (
    <>
      <Section header={t('editor.items')}>
        {bill.items.map((it) => {
          const info = activeConsumers(it)
          return (
            <div key={it.id} className="cell" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="input"
                  placeholder={t('editor.itemName')}
                  value={it.name}
                  onChange={(e) => updateItem(it.id, { name: e.target.value })}
                />
                <MoneyInput
                  satang={it.unitPrice}
                  placeholder={t('editor.price')}
                  ariaLabel={t('editor.price')}
                  onChange={(unitPrice) => updateItem(it.id, { unitPrice, qty: 1 })}
                />
                <Button variant="destructive" onClick={() => removeItem(it.id)}>
                  {t('common.delete')}
                </Button>
              </div>
              {bill.people.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <button
                    type="button"
                    className={`consumer-pill ${info.warn ? 'warn' : ''}`.trim()}
                    aria-label={`${t('editor.selectConsumers')} ${it.name || ''}`.trim()}
                    onClick={() => setEditingItemId(it.id)}
                  >
                    {info.warn ? (
                      <span>0</span>
                    ) : info.isAll ? (
                      <>
                        <span style={{ display: 'inline-flex', gap: 2 }}>
                          {info.people.map((p) => (
                            <Avatar key={p.id} name={p.name} size="sm" />
                          ))}
                        </span>
                        <span style={{ fontWeight: 600 }}>
                          {t('editor.everyone')} ({info.people.length})
                        </span>
                      </>
                    ) : (
                      info.people.map((p) => (
                        <span key={p.id} className="consumer-tag">
                          <Avatar name={p.name} size="sm" />
                          {p.name}
                        </span>
                      ))
                    )}
                    <span className="consumer-edit">▾</span>
                  </button>
                </div>
              )}
            </div>
          )
        })}
        <div className="cell" style={{ justifyContent: 'space-between' }}>
          <Button onClick={() => onChange({ items: [...bill.items, newItem()] })}>+ {t('editor.addItem')}</Button>
          {apiKey ? (
            <label
              className="btn btn-tinted"
              style={{
                minHeight: 36,
                padding: '6px 12px',
                cursor: scanning ? 'default' : 'pointer',
                opacity: scanning ? 0.5 : 1,
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              {scanning ? t('scan.scanning') : `📷 ${t('scan.button')}`}
              <input
                type="file"
                accept="image/*"
                aria-label={t('scan.button')}
                disabled={scanning}
                style={{
                  position: 'absolute',
                  inset: 0,
                  opacity: 0,
                  width: '100%',
                  height: '100%',
                  cursor: 'pointer',
                }}
                onChange={handleFileChange}
              />
            </label>
          ) : (
            <Button
              variant="tinted"
              style={{ minHeight: 36, padding: '6px 12px' }}
              onClick={() => setNeedKeyOpen(true)}
            >
              📷 {t('scan.button')}
            </Button>
          )}
        </div>
        {scanError && (
          <div className="cell" style={{ color: 'var(--red)', fontSize: 13 }}>
            {scanError}
          </div>
        )}
      </Section>

      {/* Consumer picker sheet */}
      <Sheet open={editingItem !== null} onClose={() => setEditingItemId(null)}>
        {editingItem && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong>{editingItem.name.trim() || t('editor.selectConsumers')}</strong>
              <Button onClick={() => setEditingItemId(null)}>{t('common.done')}</Button>
            </div>
            <div className="chips" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className="chip"
                aria-pressed={editingItem.consumerIds.length === 0}
                onClick={() => updateItem(editingItem.id, { consumerIds: [] })}
              >
                {t('editor.everyone')}
              </button>
              {bill.people.map((p) => {
                const active = editingItem.consumerIds.length === 0 || editingItem.consumerIds.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="chip"
                    aria-pressed={active}
                    onClick={() => toggleConsumer(editingItem, p.id)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <Avatar name={p.name} size="sm" />
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </Sheet>

      {/* Missing API key prompt sheet */}
      <Sheet open={needKeyOpen} onClose={() => setNeedKeyOpen(false)}>
        <div className="center" style={{ padding: '4px 4px 8px' }}>
          <h3 style={{ margin: '0 0 6px' }}>{t('scan.needKeyTitle')}</h3>
          <p className="muted" style={{ fontSize: 14, margin: '0 0 14px' }}>
            {t('scan.needKeyDesc')}
          </p>
          <Button
            variant="primary"
            onClick={() => {
              setNeedKeyOpen(false)
              nav('/settings')
            }}
          >
            {t('scan.goSettings')}
          </Button>
        </div>
      </Sheet>

      {/* Scanned items preview sheet */}
      <Sheet open={previewItems !== null} onClose={() => setPreviewItems(null)}>
        {previewItems && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong>{t('scan.previewTitle')}</strong>
              <Button onClick={() => setPreviewItems(null)}>{t('common.cancel')}</Button>
            </div>
            <div className="list" style={{ marginBottom: 12 }}>
              {previewItems.map((it) => (
                <div key={it.id} className="cell" style={{ gap: 6 }}>
                  <input
                    className="input"
                    value={it.name}
                    onChange={(e) =>
                      setPreviewItems((prev) =>
                        prev ? prev.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x)) : prev,
                      )
                    }
                  />
                  <MoneyInput
                    satang={it.unitPrice}
                    placeholder={t('editor.price')}
                    ariaLabel={`${t('editor.price')} ${it.name}`}
                    onChange={(unitPrice) =>
                      setPreviewItems((prev) =>
                        prev ? prev.map((x) => (x.id === it.id ? { ...x, unitPrice } : x)) : prev,
                      )
                    }
                  />
                  <Button
                    variant="destructive"
                    onClick={() => setPreviewItems((prev) => (prev ? prev.filter((x) => x.id !== it.id) : prev))}
                  >
                    {t('common.delete')}
                  </Button>
                </div>
              ))}
            </div>
            <Button variant="primary" disabled={previewItems.length === 0} onClick={confirmScannedItems}>
              {t('scan.addCount', { n: previewItems.length })}
            </Button>
          </div>
        )}
      </Sheet>
    </>
  )
}
