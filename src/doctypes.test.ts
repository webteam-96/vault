import { describe, expect, it } from 'vitest'
import { DOCS, keep, opened, shownFields } from './doctypes'

describe('document types', () => {
  it('asks no date for cards that do not expire, and one for those that do', () => {
    const asksDue = (doc: string) => DOCS['Identity document'][doc].some(f => f.kind === 'due')
    expect(['Aadhaar card', 'PAN card', 'Voter ID card'].map(asksDue)).toEqual([false, false, false])
    expect(['Passport', 'Driving licence'].map(asksDue)).toEqual([true, true])
  })
  it('has unique ids and labels in every form, and at most one reminder date', () => {
    for (const docs of Object.values(DOCS)) for (const [doc, f] of Object.entries(docs)) {
      expect(new Set(f.map(x => x.id)).size, doc).toBe(f.length)
      expect(new Set(f.map(x => x.label)).size, doc).toBe(f.length)
      expect(f.filter(x => x.kind === 'due').length, doc).toBeLessThan(2)
    }
  })
  it('opens what it saved', () => {
    const v = { holder: 'Mahesh', passport: 'Z1234567', due: '2030-01-05', pan: 'left from another type' }
    const values = keep('Identity document', 'Passport', v)
    expect(values).not.toHaveProperty('pan')
    const fields = shownFields('Identity document', 'Passport', values)
    expect(opened({ type: 'Identity document', fields, raw: { date: '2030-01-05', amount: '', note: '', doc: 'Passport', values } })).toEqual({ type: 'Identity document', doc: 'Passport', values, extra: [] })
  })
  it('reads an item saved by the older form without losing anything', () => {
    const o = opened({ type: 'Insurance policy', reminder: '2027-01-06', fields: [['Policy number', 'MV-1'], ['Vehicle', 'MH 12'], ['Agent', 'Mr K'], ['Renewal or due date', '6 Jan 2027']], raw: { date: '2027-01-06', amount: '14200', note: 'x' } })
    expect(o.doc).toBe('Vehicle insurance')
    expect(o.values).toMatchObject({ policy: 'MV-1', vehicle: 'MH 12', due: '2027-01-06', amount: '14200' })
    expect(o.extra).toEqual([['Agent', 'Mr K']])
  })
  it('keeps an old date or amount the new form does not ask for', () => {
    const o = opened({ type: 'Property paper', fields: [['Renewal or due date', '1 Jan 2027'], ['Amount', '₹500']], raw: { date: '2027-01-01', amount: '500', note: '' } })
    expect(o.extra).toHaveLength(2)
  })
})
