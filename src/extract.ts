import { DOCS, type DocField, type Values } from './doctypes'

// Finds the details of a document in its words. The words come from a photo, so they can hold mistakes:
// a value is only taken when it looks like what is asked, and the person checks everything before it is saved.

/** Which document this is. Long papers come first, because they often mention an Aadhaar or PAN number too. */
const KIND: [RegExp, string, string][] = [
  [/life insurance|sum assured|life assured|maturity benefit/i, 'Insurance policy', 'Life insurance'],
  [/(motor|vehicle|car|two.?wheeler)[\s\S]{0,60}(insurance|policy)|insured.?s? declared value|own damage/i, 'Insurance policy', 'Vehicle insurance'],
  [/(health|mediclaim|medical)[\s\S]{0,40}(insurance|policy)|mediclaim/i, 'Insurance policy', 'Health insurance'],
  [/(shop|home|house|fire|burglary|shopkeeper)[\s\S]{0,40}(insurance|policy)/i, 'Insurance policy', 'Home or shop insurance'],
  [/insurance[\s\S]*policy (no|number)|policy (no|number)[\s\S]*insurance/i, 'Insurance policy', 'Other insurance'],
  [/sale deed|deed of sale|index.?(ii|2)\b/i, 'Property paper', 'Sale deed'],
  [/7\s?\/\s?12|satbara|property card|record of rights/i, 'Property paper', 'Land record (7/12 or property card)'],
  [/(rent|rental|lease|leave and licen[cs]e) (agreement|deed)|agreement of (rent|lease)/i, 'Agreement', 'Rent agreement'],
  [/\blast will\b|will and testament/i, 'Other', 'Will'],
  [/fixed deposit|term deposit|deposit (receipt|advice)/i, 'Bank or investment', 'Fixed deposit'],
  [/mutual fund|folio/i, 'Bank or investment', 'Mutual fund or shares'],
  [/public provident|\bppf\b|\buan\b|national pension|provident fund/i, 'Bank or investment', 'PPF, EPF or NPS'],
  [/safe deposit|locker (no|number|rent|agreement)/i, 'Bank or investment', 'Bank locker'],
  [/(property|house|municipal|income|professional|water) tax[\s\S]*(receipt|paid|bill|challan)|tax receipt/i, 'Bill or receipt', 'Tax receipt'],
  [/birth certificate|certificate of birth|marriage certificate|certificate of marriage/i, 'Identity document', 'Birth or marriage certificate'],
  [/driving licen[cs]e|\bdl no/i, 'Identity document', 'Driving licence'],
  [/republic of india[\s\S]*passport|passport[\s\S]*republic of india|P<IND/i, 'Identity document', 'Passport'],
  [/election commission|elector.?s? (photo|name)|\bepic\b/i, 'Identity document', 'Voter ID card'],
  [/income tax department|permanent account number/i, 'Identity document', 'PAN card'],
  [/aadhaar|aadhar|unique identification|uidai|government of india[\s\S]*\b\d{4} \d{4} \d{4}\b/i, 'Identity document', 'Aadhaar card'],
  [/gst(in)?\b[\s\S]*registration|registration certificate|shop act|shops? and establishments?|udyam|trade licen[cs]e/i, 'Identity document', 'Business licence or registration'],
  [/warranty|tax invoice|\binvoice\b/i, 'Bill or receipt', 'Purchase bill or warranty'],
  [/(electricity|gas|water|telephone|mobile|broadband|credit card) (bill|statement)|bill (no|number|date)|consumer (no|number)/i, 'Bill or receipt', 'Bill to pay'],
  [/passbook|account statement|statement of account|\bifsc\b/i, 'Bank or investment', 'Bank account'],
  [/mark ?sheet|statement of marks|degree of|board of secondary|passing certificate/i, 'Other', 'Education certificate'],
  [/patient|diagnosis|laborator|prescription|discharge summary/i, 'Other', 'Medical report'],
]
export function detect(text: string): { type: string; doc: string } | undefined {
  const k = KIND.find(([re]) => re.test(text))
  if (k) return { type: k[1], doc: k[2] }
  // The heading of an Aadhaar card is small and often unreadable; its number and the VID are not.
  if (/\b\d{4} \d{4} \d{4}\b[\s\S]*\bVID\b|\b(dob|birth)\b[\s\S]{0,80}\b\d{4} \d{4} \d{4}\b/i.test(text)) return { type: 'Identity document', doc: 'Aadhaar card' }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Every real date in the words, as yyyy-mm-dd. Indian papers write the day first. */
export function dates(s: string): string[] {
  const re = /\b(\d{1,2}) ?[/.-] ?(\d{1,2}) ?[/.-] ?(\d(?: ?\d){3})\b|\b(\d{1,2})(?:st|nd|rd|th)?[ ./-]*([a-z]{3})[a-z]*[ .,/-]*(\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/gi
  return [...s.matchAll(re)].map(m => {
    const [y, mo, d] = m[1] ? [m[3].replace(/ /g, ''), +m[2], +m[1]] : m[4] ? [m[6], MONTHS.indexOf(m[5].toLowerCase()) + 1, +m[4]] : [m[7], +m[8], +m[9]]
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const real = new Date(iso + 'T00:00Z')
    return +y >= 1900 && +y < 2100 && !isNaN(+real) && real.toISOString().startsWith(iso) ? iso : ''
  }).filter(Boolean)
}
const rupees = (s: string) => {
  const m = s.match(/(?:₹|rs\.?|inr)\s*([\d,]{2,}\d|\d{2,})/i) ?? s.match(/(?:^|[^\d/.-])(\d{1,3}(?:,\d{2,3})+|\d{3,9})(?![\d/-])/)
  const n = m?.[1].replace(/,/g, '').replace(/^0+/, '')
  return n && n.length <= 12 ? n : undefined
}
const words = (s: string) => {
  const x = s.replace(/^[\s:;.,|\-–=*]+|[\s:;,|\-–=*]+$/g, '').replace(/\s+/g, ' ')
  return x.length > 1 && x.length <= 120 && /[a-z0-9]{2}/i.test(x) ? x : undefined
}
/** A person's or firm's name: no digits, and no leftovers of badly read letters around it. */
const name = (s: string) => {
  const m = s.match(/[A-Z][A-Za-z.']*(?: [A-Z][A-Za-z.']*)+/g)?.sort((a, b) => b.length - a.length)[0].replace(/ ([A-Z])\1$/, '')
  return m && !/\b(government|india|department|name|father|husband|date|birth|address|number|card|authority|signature)\b/i.test(m) ? m : undefined
}
const code = (s: string) => s.match(/\b(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,}[A-Z0-9]\b/i)?.[0]

const DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' }
const LETTER: Record<string, string> = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' }
/** A number with a fixed pattern (A = letter, 9 = digit), even when a photo split it with a space or mixed up O and 0. */
export function fixed(lines: string[], pattern: string, ok: RegExp): string | undefined {
  for (const l of lines) {
    const parts = l.toUpperCase().split(/[\s-]+/)
    for (let i = 0; i < parts.length; i++) for (let n = 1; n <= 4; n++) {
      const raw = parts.slice(i, i + n).join('')
      if (raw.length !== pattern.length || !/^[A-Z0-9]+$/.test(raw)) continue
      const x = [...raw].map((c, k) => (pattern[k] === '9' ? DIGIT[c] : LETTER[c]) ?? c).join('')
      // Most of the digits must really be digits, or an ordinary word would pass.
      if ([...raw].filter((c, k) => pattern[k] === '9' && /\d/.test(c)).length * 4 >= pattern.replace(/A/g, '').length * 3 && ok.test(x)) return x
    }
  }
}

/** What stands after a label, on the same line or the one below it. */
function after<T>(lines: string[], label: RegExp, take: (s: string) => T | undefined): T | undefined {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(label)
    if (!m) continue
    const rest = lines[i].slice(m.index! + m[0].length)
    const hit = take(rest) ?? (/[a-z0-9]{2}/i.test(rest.replace(/\(.*?\)/g, '')) && take === (words as unknown) ? undefined : /:/.test(lines[i + 1] ?? '') ? undefined : take(lines[i + 1] ?? ''))
    if (hit) return hit
  }
}

const last4 = (s: string) => s.match(/\d(?:[ -]?\d){3,}(?!\d)|[x*]{2,}[ -]?\d{4}\b/i)?.[0].replace(/\D/g, '').slice(-4)
const pinned = (lines: string[]) => { // an address runs over several lines, and ends at the PIN code
  const i = lines.findIndex(l => /\baddress\b/i.test(l))
  if (i < 0) return
  const got: string[] = []
  for (const l of [lines[i].replace(/^.*?address[^:a-z]*:?/i, ''), ...lines.slice(i + 1, i + 6)]) {
    if (got.length && /^[a-z][a-z /.]{2,30}:/i.test(l)) break
    const x = words(l)?.replace(/^[S35]\/[O0]\b/, 'S/O').replace(/(\b\d{3} ?\d{3}\b).*$/, '$1').replace(/,\s*\W*\w{0,2}\W*$/, '')
    if (x && (got.length || x.length > 3)) got.push(x)
    if (/\b\d{3} ?\d{3}\b/.test(l)) break
  }
  return got.join(', ').slice(0, 120) || undefined
}

type Find = (lines: string[], text: string) => string | undefined
const lab = (re: RegExp, take: (s: string) => string | undefined = words): Find => l => after(l, re, take)
const day = (re: RegExp, last = false): Find => l => after(l, re, s => last ? dates(s).pop() : dates(s)[0])
const first = (...f: Find[]): Find => (l, t) => { for (const x of f) { const v = x(l, t); if (v) return v } }
const like = (re: RegExp): Find => (_, t) => t.match(re)?.[0].replace(/\s+/g, ' ')
const line = (re: RegExp): Find => l => { const x = l.find(y => re.test(y)); return x && words(x) }

const born = day(/date of birth|birth|\bdob\b/i)
/** The two coded lines at the foot of a passport are the easiest part to read. */
const mrz = (t: string) => {
  const s = t.replace(/ /g, '').toUpperCase(), a = s.match(/P<IND([A-Z]+)<<([A-Z<]+)/), b = s.match(/([A-Z]\d{7})<?\dIND(\d{6})\d[MFX<](\d{6})\d/)
  const cap = (x: string) => x.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())
  const at = (x: string, century: string) => dates(`${century}${x.slice(0, 2)}-${x.slice(2, 4)}-${x.slice(4)}`)[0]
  return { holder: a ? cap(a[2].split(/<<|<[KCSE<]*$/)[0].replace(/</g, ' ').trim() + ' ' + a[1]) : undefined, passport: b?.[1], due: b && at(b[3], '20'), born: b && at(b[2], +b[2].slice(0, 2) > new Date().getFullYear() % 100 ? '19' : '20') }
}

/** By field id, for every document that has it. */
const COMMON: Record<string, Find> = {
  holder: lab(/\bname(?: of (?:the )?(?:\w+ )?(?:holder|student|candidate|patient|insured|owner|child))?\b|\bpatient\b/i, name),
  born, address: pinned,
  gender: (_, t) => { const m = t.match(/\b(female|male|transgender)\b/i)?.[1]; return m && m[0].toUpperCase() + m.slice(1).toLowerCase() },
  company: first(line(/\b(insurance|assurance)\b.*\b(ltd|limited|company|co|corporation)\b/i), lab(/(?:fund house|broker|sold by|seller|biller)\b/i), line(/\b(ltd|limited|corporation|board|company|traders|stores|electronics|mutual fund)\b/i)),
  policy: lab(/policy\s*(?:\/ ?certificate )?(?:no|number|id)\b\.?/i, code),
  people: lab(/(?:members?|persons?|people|lives) (?:covered|insured)/i),
  vehicle: like(/\b[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{1,3}[ -]?\d{4}\b/),
  cover: lab(/sum (?:assured|insured)|insured.?s? declared value|\bidv\b|cover(?:age)?(?: amount)?/i, rupees),
  bank: line(/\bbank\b/i), nominee: lab(/nominee(?:'?s)?(?: name)?/i, s => name(s)),
  survey: lab(/(?:survey|gat|plot|cts|khasra)\s*(?:no|number)\b\.?/i, s => s.match(/\d[\w/-]*/)?.[0]),
  reg: lab(/(?:registration|document|regn?\.?|serial)\s*(?:no|number)\b\.?/i, code), licence: first(lab(/(?:gstin|licen[cs]e|registration|certificate|udyam)[a-z ]*(?:no|number)?\b\.?/i, code)),
  folio: lab(/folio\s*(?:no|number)?\b\.?|demat[a-z ]*(?:no|number)\b\.?/i, code), account: lab(/(?:account|a\/c|uan|pran)\s*(?:no|number)?\b\.?/i, s => s.match(/\d[\d -]{6,}\d/)?.[0]),
  receipt: lab(/(?:receipt|deposit|fdr?|account|a\/c)\s*(?:no|number)\b\.?/i, code), rate: (_, t) => t.match(/(\d{1,2}(?:\.\d{1,2})?) ?%/)?.[1],
  locker: lab(/locker\s*(?:no|number)\b\.?/i, s => s.match(/\b[A-Z]?-?\d[\w-]*/i)?.[0]),
  last4: lab(/(?:account|a\/c)\s*(?:no|number)?\b\.?/i, last4),
  number: lab(/(?:bill|invoice|receipt|consumer|customer|certificate|seat|roll|reference|document)\s*(?:no|number|id)\b\.?/i, code),
  year: like(/\b(?:19|20)\d{2} ?[-–/] ?(?:20)?\d{2}\b/), office: line(/\b(sub.?registrar|municipal|corporation|hospital|clinic|college|school|university|board)\b/i),
  party: lab(/\b(?:lessor|licensor|landlord|owner|tenant|lessee|licensee)\b/i, name), notice: like(/\b(?:\d+|one|two|three) months?.{0,3} notice\b/i),
  deposit: lab(/(?:security )?deposit/i, rupees),
  amount: first(lab(/(?:total |net |gross |annual |yearly )+premium|premium (?:paid|payable|amount)/i, rupees), lab(/premium/i, rupees), lab(/(?:deposit|principal|invested|investment) amount|amount (?:of deposit|deposited|invested)/i, rupees),
    lab(/monthly rent|\brent\b/i, rupees), lab(/grand total|net payable|(?:total |bill )?amount (?:payable|due|paid)|total amount|bill amount/i, rupees), lab(/\btotal\b|\bamount\b/i, rupees)),
  maturity: day(/maturity/i), start: day(/(?:start|commence\w*|with effect|period|\bfrom\b)(?: date)?/i),
  issued: first(day(/date of (?:issue|registration|report|purchase|payment)|issued? (?:on|date)|(?:registration|invoice|bill|receipt|report|payment) date|registered on|dated?\b/i)),
  due: first(day(/valid(?:ity)?(?: \w+)? ?(?:till|until|up ?to|to)|valid (?:thru|through)|date of expiry|expiry(?: date)?|expires?(?: on)?|validity/i, true),
    day(/(?:renewal|next premium|premium due|due|maturity|pay by|payment due|warranty (?:ends|till)|next visit|end)(?: date)?/i), day(/period of (?:insurance|cover)|policy period|to midnight of|insurance period/i, true)),
}
/** Where one document needs its own way. */
const OWN: Record<string, Record<string, Find>> = {
  'Aadhaar card': {
    // The English name is printed on the line above the date of birth.
    holder: (l, t) => { const i = l.findIndex(x => /\bdob\b|date of birth|year of birth|\bbirth\b/i.test(x) || dates(x).length > 0); for (let j = i - 1; j >= 0 && j > i - 4; j--) { const n = name(l[j]); if (n) return n } return i < 0 ? COMMON.holder(l, t) : undefined },
    born: (l, t) => born(l, t) ?? dates(t).sort()[0], // the label is often unreadable; any other date on the card is later
    // Only the last four are ever taken. A 16-digit number is the VID, not the Aadhaar number.
    last4: (_, t) => t.replace(/\b\d{4} ?\d{4} ?\d{4} ?\d{4}\b/g, '').match(/(?:\b\d{4}|[X*]{4}) ?(?:\d{4}|[X*]{4}) ?(\d{4})\b/i)?.[1],
  },
  'PAN card': {
    pan: l => fixed(l, 'AAAAA9999A', /^[A-Z]{3}[PCHABGJLFT][A-Z]\d{4}[A-Z]$/), born,
    holder: (l, t) => COMMON.holder(l.filter(x => !/father/i.test(x)), t) ?? (i => i < 0 ? undefined : l.slice(i + 1, i + 5).map(name).find(Boolean))(l.findIndex(x => /income ?tax/i.test(x))),
  },
  'Passport': {
    holder: (_, t) => mrz(t).holder, passport: (_, t) => mrz(t).passport ?? t.match(/\b[A-Z]\d{7}\b/)?.[0], born: (l, t) => mrz(t).born ?? born(l, t),
    issued: day(/date of issue/i), due: (l, t) => mrz(t).due ?? day(/date of expiry/i, true)(l, t),
  },
  'Driving licence': { dl: first(like(/\b[A-Z]{2}[ -]?\d{2}[ -]?(?:19|20)\d{2}[ -]?\d{7}\b/), l => fixed(l, 'AA9999999999999', /^[A-Z]{2}\d{2}(19|20)\d{9}$/)?.replace(/^(.{4})/, '$1 ')) },
  'Voter ID card': { epic: like(/\b[A-Z]{3}\d{7}\b/), holder: first(lab(/elector'?.?s? name/i, name), COMMON.holder) },
  'Other identity document': { number: lab(/(?:no|number|id)\b\.?/i, code) },
  'Business licence or registration': { holder: first(lab(/(?:legal|trade|business|enterprise)[a-z ]* name|name of (?:the )?(?:business|establishment|enterprise|shop)/i)) },
  'Rent agreement': { due: first(day(/\b(?:to|till|until|ending|ends?)\b/i), COMMON.due) },
  'Fixed deposit': { due: day(/maturity/i) },
  'Life insurance': { due: day(/(?:next|renewal) (?:premium|due)[a-z ]*/i) },
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The details this document asks for that could be found. What is not here was not found. */
export function extract(type: string, doc: string, text: string): Values {
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean), got: Values = {}
  for (const f of DOCS[type]?.[doc] ?? []) {
    const v = (OWN[doc]?.[f.id] ?? COMMON[f.id] ?? own(f))(lines, text)
    if (v) got[f.id] = v.slice(0, f.digits ?? 120)
  }
  return got
}
const own = (f: DocField): Find => f.kind === 'money' ? lab(new RegExp(escape(f.label), 'i'), rupees) : f.kind ? day(new RegExp(escape(f.label), 'i')) : lab(new RegExp(escape(f.label), 'i'))
