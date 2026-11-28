import { useState } from 'react'
import { newItem } from '../../domain/factory'
import { formatBaht, parseBaht, type Satang } from '../../domain/money'
import type { Bill, Item, Person } from '../../domain/types'
import { useT } from '../../i18n'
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
  const [editingItemId, setEditingItemId] = useState<string | null>(null)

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
        <div className="cell">
          <Button onClick={() => onChange({ items: [...bill.items, newItem()] })}>+ {t('editor.addItem')}</Button>
        </div>
      </Section>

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
    </>
  )
}
