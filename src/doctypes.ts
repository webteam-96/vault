import { fmt, rupee, type Item } from './store'

// What to ask for each kind of document. Taken from what is printed on the real Indian documents: an Aadhaar, PAN or
// voter ID card has no expiry date, so no date is asked; a passport or a driving licence has one.
// `due` is the date the app can remind about. Every field may be left empty.

export type DocField = { id: string; label: string; kind?: 'text' | 'date' | 'due' | 'money'; hint?: string; digits?: number }

const t = (id: string, label: string, hint?: string): DocField => ({ id, label, hint })
const date = (id: string, label: string): DocField => ({ id, label, kind: 'date' })
const due = (label: string): DocField => ({ id: 'due', label, kind: 'due' })
const money = (id: string, label: string): DocField => ({ id, label, kind: 'money' })
const last4 = (label: string): DocField => ({ id: 'last4', label, digits: 4, hint: 'Only the last 4, to keep it safe.' })

const holder = t('holder', 'Name on the card'), nominee = t('nominee', 'Nominee'), company = t('company', 'Insurance company'), policy = t('policy', 'Policy number')
const born = date('born', 'Date of birth')
const bank = t('bank', 'Bank and branch'), premium = money('amount', 'Premium'), cover = money('cover', 'Cover'), address = t('address', 'Property address'), survey = t('survey', 'Survey or plot number')
const party = t('party', 'Agreement with'), start = date('start', 'Start date')

export const DOCS: Record<string, Record<string, DocField[]>> = {
  'Identity document': {
    'Aadhaar card': [holder, last4('Last 4 digits of Aadhaar'), born, t('gender', 'Gender'), t('address', 'Address')],
    'PAN card': [holder, t('pan', 'PAN number'), born],
    'Passport': [holder, t('passport', 'Passport number'), born, date('issued', 'Date of issue'), due('Date of expiry')],
    'Driving licence': [holder, t('dl', 'Driving licence number'), born, due('Valid until')],
    'Voter ID card': [holder, t('epic', 'Voter ID (EPIC) number')],
    'Birth or marriage certificate': [t('holder', 'Name on the certificate'), t('reg', 'Registration number'), date('issued', 'Date of registration')],
    'Business licence or registration': [t('holder', 'Business name'), t('licence', 'Licence number'), due('Valid until')],
    'Other identity document': [holder, t('number', 'Document number'), due('Valid until')],
  },
  'Insurance policy': {
    'Life insurance': [company, policy, money('cover', 'Sum assured'), premium, due('Next premium date'), date('maturity', 'Maturity date'), nominee],
    'Health insurance': [company, policy, cover, t('people', 'People covered'), premium, due('Renewal date')],
    'Vehicle insurance': [company, policy, t('vehicle', 'Vehicle'), premium, due('Renewal date')],
    'Home or shop insurance': [company, policy, cover, premium, due('Renewal date')],
    'Other insurance': [company, policy, cover, premium, due('Renewal date')],
  },
  'Property paper': {
    'Sale deed': [address, t('reg', 'Registration number'), date('issued', 'Date of registration'), t('office', 'Sub-Registrar office'), survey],
    'Land record (7/12 or property card)': [address, survey, t('holder', 'Owner on record')],
    'Other property paper': [address, t('reg', 'Document number'), date('issued', 'Date of document')],
  },
  'Bank or investment': {
    'Bank account': [bank, last4('Last 4 digits of the account'), nominee],
    'Fixed deposit': [bank, t('receipt', 'Receipt number'), money('amount', 'Amount deposited'), t('rate', 'Interest rate (%)'), due('Maturity date'), nominee],
    'Mutual fund or shares': [t('company', 'Fund house or broker'), t('folio', 'Folio or demat number'), money('amount', 'Amount invested'), nominee],
    'PPF, EPF or NPS': [t('bank', 'Bank or office'), t('account', 'Account or UAN number'), nominee],
    'Bank locker': [bank, t('locker', 'Locker number'), t('key', 'Where the key is kept'), money('amount', 'Yearly rent'), due('Rent due date'), nominee],
    'Other investment': [t('company', 'Company or office'), t('number', 'Reference number'), money('amount', 'Amount invested'), due('Maturity date'), nominee],
  },
  'Agreement': {
    'Rent agreement': [party, address, money('amount', 'Monthly rent'), money('deposit', 'Security deposit'), start, due('End date'), t('notice', 'Notice period')],
    'Other agreement': [party, money('amount', 'Amount'), start, due('End date')],
  },
  'Bill or receipt': {
    'Bill to pay': [t('company', 'Bill from'), t('number', 'Bill or customer number'), money('amount', 'Amount'), due('Pay by')],
    'Tax receipt': [t('office', 'Paid to'), t('number', 'Receipt number'), t('year', 'For the year'), money('amount', 'Amount'), date('issued', 'Date paid'), due('Next due date')],
    'Purchase bill or warranty': [t('company', 'Shop or company'), t('number', 'Bill number'), money('amount', 'Amount'), date('issued', 'Date of purchase'), due('Warranty ends')],
  },
  'Other': {
    'Will': [date('issued', 'Date of registration'), t('lawyer', 'Lawyer or executor'), t('place', 'Where the original is kept')],
    'Medical report': [t('holder', 'Patient'), t('office', 'Doctor or hospital'), date('issued', 'Date of report'), due('Next visit')],
    'Education certificate': [t('holder', 'Name on the certificate'), t('office', 'School, college or board'), t('number', 'Roll or certificate number'), t('year', 'Year')],
    'Something else': [t('number', 'Reference number'), money('amount', 'Amount'), due('Date to remember')],
  },
}
export const TYPES = Object.keys(DOCS)

export type Values = Record<string, string>
type Saved = Pick<Partial<Item>, 'type' | 'fields' | 'raw' | 'reminder'>

/** What to show when the form opens. Items saved by the older form are read from their labels. */
export function opened(d: Saved): { type: string; doc: string; values: Values; extra: [string, string][] } {
  const type = d.type && DOCS[d.type] ? d.type : ''
  if (!type) return { type, doc: '', values: {}, extra: d.raw?.extra ?? [] }
  const old = new Map(d.fields ?? []), docs = Object.entries(DOCS[type]), when = d.raw?.date || d.reminder || ''
  // An older item does not say which document it is: take the one whose fields it has most of, or the last ("other").
  const score = (f: DocField[]) => f.filter(x => old.has(x.label)).length
  const best = docs.reduce((a, b) => (score(b[1]) > score(a[1]) ? b : a), docs[docs.length - 1])
  const doc = d.raw?.doc && DOCS[type][d.raw.doc] ? d.raw.doc : best[0]
  const form = DOCS[type][doc]
  const values: Values = d.raw?.values ? { ...d.raw.values } : Object.fromEntries(form.map(f => [f.id,
    f.kind === 'due' ? when : f.id === 'amount' && d.raw?.amount ? d.raw.amount : f.kind === 'money' ? (old.get(f.label) ?? '').replace(/\D/g, '') : f.kind === 'date' ? '' : old.get(f.label) ?? '']))
  // Never drop something the owner saved just because this form has no place for it.
  const placed = (label: string) => form.some(f => f.label === label) || ['Document', 'Note', 'Notes'].includes(label)
    || (label === 'Amount' && form.some(f => f.id === 'amount')) || (label === 'Renewal or due date' && form.some(f => f.kind === 'due'))
  return { type, doc, values, extra: d.raw?.extra ?? (d.fields ?? []).filter(([label]) => !placed(label)) }
}

/** The filled-in fields as they are shown on the file's page. */
export const shownFields = (type: string, doc: string, v: Values): [string, string][] => [
  ['Document', doc],
  ...DOCS[type][doc].filter(f => v[f.id]?.trim()).map((f): [string, string] => {
    const x = v[f.id].trim()
    return [f.label, f.kind === 'money' ? rupee(Number(x)) : f.kind === 'date' || f.kind === 'due' ? fmt(x) : x]
  }),
]
/** Only what this document asks for, so nothing typed for another type is kept unseen. */
export const keep = (type: string, doc: string, v: Values): Values => Object.fromEntries(DOCS[type][doc].filter(f => v[f.id]?.trim()).map(f => [f.id, v[f.id].trim()]))
