import * as api from './api'
import { changePassword, createKeys, newRecoveryKey, unlock, WrongSecret } from './crypto'
import { addDays, TODAY, type Draft } from './store'
import { loadVault, saveItem } from './vault'

// Opens a sample account so the app can be shown with something in it. Offered in a development build and in the
// server-less build, where it opens by itself on the first visit.
// Nothing here is faked: it signs up and saves through the same calls the screens make, so every item, loan and
// family member is real data in the local database. The Welcome screen offers it only in a development build,
// where the server hands the sign-in code back instead of sending an SMS.
// ponytail: the demo's recovery key is thrown away, so this account can only be opened with the password below.
export const DEMO = { phone: '9811100031', password: 'demovault2026', name: 'Mahesh Joshi' }

/** Sample accounts made before 2026-12-28 have the password with spaces. Move them to the new one and keep their data. */
export async function renewPassword(): Promise<void> {
  try { await api.putPasswordCopy((await changePassword(await api.getKeys(), 'demo vault 2026', 'password', DEMO.password)).password) }
  catch (e) { if (!(e instanceof WrongSecret)) throw e } // already new, or the person chose their own
}

/** A picture of a paper, so photo items have something to show. */
async function paper(title: string, lines: string[]): Promise<File> {
  const c = Object.assign(document.createElement('canvas'), { width: 600, height: 800 })
  const g = c.getContext('2d')!
  g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, 600, 800)
  g.fillStyle = '#1f3a8a'; g.fillRect(0, 0, 600, 96)
  g.fillStyle = '#fff'; g.font = '600 30px sans-serif'; g.fillText(title, 36, 60)
  g.fillStyle = '#26324f'; g.font = '22px sans-serif'
  lines.forEach((l, i) => g.fillText(l, 36, 160 + i * 44))
  g.strokeStyle = '#c5cce0'
  for (let y = 180 + lines.length * 44; y < 700; y += 40) { g.beginPath(); g.moveTo(36, y); g.lineTo(564, y); g.stroke() }
  g.fillStyle = '#8e1b2b'; g.beginPath(); g.arc(490, 700, 44, 0, Math.PI * 2); g.fill()
  const blob = await new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('Could not draw the sample paper.'))), 'image/png'))
  return new File([blob], title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png', { type: 'image/png' })
}

export async function openDemo(): Promise<void> {
  const { devCode } = await api.requestCode(DEMO.phone)
  if (!devCode) throw new Error('The demo needs the development server.')
  const { hasKeys } = await api.verifyCode(DEMO.phone, devCode)
  if (hasKeys) { // set up on an earlier visit: just open it
    await renewPassword()
    await api.startSession(await unlock(await api.getKeys(), DEMO.password, 'password'))
    return
  }
  const { bundle, ...keys } = await createKeys(DEMO.password, newRecoveryKey())
  await api.putKeys(bundle)
  await api.startSession(keys)

  for (const [name, relation, phone] of [['Sunita Joshi', 'Wife', '9811100002'], ['Aarav Joshi', 'Son', '9811100003'], ['Kavya Joshi', 'Daughter', '9811100004']])
    await api.inviteMember({ name, relation, phone, yourName: DEMO.name })
  const { members } = await loadVault()
  const [sunita, aarav, kavya] = ['Sunita Joshi', 'Aarav Joshi', 'Kavya Joshi'].map(n => members.find(m => m.name === n)!.id)
  await api.putRelease(14, [sunita, aarav])

  const day = (n: number) => addDays(TODAY, n)
  const say = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  const items: [Draft, boolean][] = [
    [{ title: 'LIC term policy', type: 'Insurance policy', kind: 'photo', tab: 'family', who: 'after', members: [sunita, aarav], reminder: day(16),
       fields: [['Policy number', '884213907'], ['Sum assured', '₹50,00,000'], ['Renewal or due date', say(day(16))]],
       raw: { date: day(16), amount: '24000', note: 'Agent: Mr Kulkarni, 98220 55667' },
       file: await paper('LIC term policy', ['Policy no. 884213907', 'Life assured: Mahesh Joshi', 'Sum assured: Rs 50,00,000', 'Yearly premium: Rs 24,000']) }, false],
    [{ title: 'Flat sale deed, Pune', type: 'Property paper', kind: 'photo', tab: 'family', who: 'after', members: [sunita],
       fields: [['Note', 'Registered 3 Aug 2014, survey number 112/4B. The original is in the bank locker.']],
       raw: { date: '', amount: '', note: 'Registered 3 Aug 2014, survey number 112/4B. The original is in the bank locker.' },
       file: await paper('Sale deed', ['Flat 302, Shanti Niwas, Kothrud, Pune', 'Registered on 3 August 2014', 'Survey number 112/4B', 'Purchaser: Mahesh Joshi']) }, true],
    [{ title: 'Health insurance card', type: 'Insurance policy', kind: 'photo', tab: 'family', who: 'now', members: [sunita, aarav, kavya], reminder: day(38),
       fields: [['Policy number', 'H-20417733'], ['Cover', '₹10,00,000'], ['Renewal or due date', say(day(38))]],
       raw: { date: day(38), amount: '18500', note: 'Cashless at Deenanath and Sahyadri hospitals' },
       file: await paper('Family health cover', ['Policy no. H-20417733', 'Cover: Rs 10,00,000', 'Members: Mahesh, Sunita, Aarav, Kavya']) }, false],
    [{ title: 'Bank locker details', type: 'Bank or investment', kind: 'note', tab: 'family', who: 'after', members: [sunita],
       fields: [['Note', 'Locker 214, Deccan Gymkhana branch. The key is in the steel cupboard, top shelf, inside the blue tin.']],
       raw: { date: '', amount: '', note: 'Locker 214, Deccan Gymkhana branch. The key is in the steel cupboard, top shelf, inside the blue tin.' } }, true],
    [{ title: 'Shop rent agreement', type: 'Agreement', kind: 'photo', tab: 'business', who: 'now', members: [aarav], reminder: day(66),
       fields: [['Monthly rent', '₹42,000'], ['Renewal or due date', say(day(66))]],
       raw: { date: day(66), amount: '42000', note: 'Landlord: Mr Deshpande. 11-month agreement.' },
       file: await paper('Leave and licence', ['Shop 7, Laxmi Road, Pune', 'Licensee: Joshi Stores', 'Monthly rent: Rs 42,000', 'Term: 11 months']) }, false],
    [{ title: 'GST registration', type: 'Identity document', kind: 'note', tab: 'business', who: 'me', members: [],
       fields: [['Note', 'GSTIN 27AAEPJ4821K1Z5. Returns are filed by Mehta and Rao.']],
       raw: { date: '', amount: '', note: 'GSTIN 27AAEPJ4821K1Z5. Returns are filed by Mehta and Rao.' } }, false],
    [{ title: 'Car insurance', type: 'Insurance policy', kind: 'photo', tab: 'family', who: 'now', members: [sunita], reminder: day(9),
       fields: [['Policy number', 'MV-55120934'], ['Vehicle', 'MH 12 KT 4471'], ['Renewal or due date', say(day(9))]],
       raw: { date: day(9), amount: '14200', note: 'Zero depreciation cover. Garage: Sai Service, Karve Road' },
       file: await paper('Motor insurance', ['Policy no. MV-55120934', 'Vehicle: MH 12 KT 4471', 'Insured: Mahesh Joshi', 'Yearly premium: Rs 14,200']) }, false],
    [{ title: 'Aadhaar and PAN cards', type: 'Identity document', kind: 'photo', tab: 'family', who: 'now', members: [sunita, aarav, kavya],
       fields: [['Note', 'Copies of all four Aadhaar cards and both PAN cards. Originals are in the steel cupboard.']],
       raw: { date: '', amount: '', note: 'Copies of all four Aadhaar cards and both PAN cards. Originals are in the steel cupboard.' },
       file: await paper('Identity papers', ['Aadhaar: Mahesh, Sunita, Aarav, Kavya', 'PAN: Mahesh, Sunita', 'Copies only']) }, false],
    [{ title: 'Mutual funds and fixed deposits', type: 'Bank or investment', kind: 'note', tab: 'family', who: 'after', members: [sunita, aarav],
       fields: [['Note', 'SIPs through Mr Bhave, 98220 11873. Two fixed deposits at the Deccan Gymkhana branch, in joint names with Sunita.']],
       raw: { date: '', amount: '', note: 'SIPs through Mr Bhave, 98220 11873. Two fixed deposits at the Deccan Gymkhana branch, in joint names with Sunita.' } }, true],
    [{ title: 'My will', type: 'Other', kind: 'note', tab: 'family', who: 'after', members: [sunita, aarav, kavya],
       fields: [['Note', 'Registered on 12 Jan 2023. The original is with Advocate Phadke, Sadashiv Peth, 020 2445 1190.']],
       raw: { date: '', amount: '', note: 'Registered on 12 Jan 2023. The original is with Advocate Phadke, Sadashiv Peth, 020 2445 1190.' } }, true],
    [{ title: 'Property tax receipt', type: 'Bill or receipt', kind: 'photo', tab: 'family', who: 'me', members: [], reminder: day(52),
       fields: [['Amount', '₹11,840'], ['Renewal or due date', say(day(52))]],
       raw: { date: day(52), amount: '11840', note: 'Paid online to the Pune Municipal Corporation' },
       file: await paper('Property tax', ['Flat 302, Shanti Niwas, Kothrud', 'Paid: Rs 11,840', 'Pune Municipal Corporation']) }, false],
    [{ title: 'Shop Act licence', type: 'Identity document', kind: 'photo', tab: 'business', who: 'now', members: [aarav], reminder: day(45),
       fields: [['Licence number', 'PN/II/118204'], ['Renewal or due date', say(day(45))]],
       raw: { date: day(45), amount: '1200', note: 'Renew at the ward office or online' },
       file: await paper('Shop Act licence', ['Joshi Stores, Laxmi Road, Pune', 'Licence no. PN/II/118204', 'Owner: Mahesh Joshi']) }, false],
    [{ title: 'Shop insurance', type: 'Insurance policy', kind: 'note', tab: 'business', who: 'now', members: [aarav], reminder: day(6),
       fields: [['Policy number', 'SK-7719043'], ['Cover', '₹25,00,000'], ['Renewal or due date', say(day(6))]],
       raw: { date: day(6), amount: '9600', note: 'Covers stock, fire and theft' } }, false],
    [{ title: 'Supplier credit terms', type: 'Agreement', kind: 'note', tab: 'business', who: 'me', members: [],
       fields: [['Note', 'Gupta Traders: 30 days credit, limit ₹2,00,000. Shah Wholesale: 15 days, pay by cheque.']],
       raw: { date: '', amount: '', note: 'Gupta Traders: 30 days credit, limit ₹2,00,000. Shah Wholesale: 15 days, pay by cheque.' } }, false],
  ]
  for (const [draft, sealed] of items) await saveItem(draft, sealed, members)

  const loan = (dir: string, person: string, phone: string, amount: number, daysAgo: number, note: string) =>
    api.recordLoan({ dir, person, phone, amount, date: day(-daysAgo), note, yourName: DEMO.name })
  const confirm = async (link: string) => api.linkConfirm(link, (await api.linkCode(link)).devCode!)

  const dinesh = await loan('lent', 'Dinesh Patel', '9811100011', 150000, 29, 'For his new delivery van')
  await confirm(dinesh.link)
  await api.setLoanReminder(dinesh.id, day(21))
  const harish = await loan('borrowed', 'Harish Kulkarni', '9811100012', 40000, 70, 'Diwali stock for the shop')
  await confirm(harish.link)
  await loan('lent', 'Prakash Rao', '9811100013', 20000, 3, 'Shop shutter repair')
  const imran = await loan('lent', 'Imran Shaikh', '9811100014', 25000, 84, 'Hand loan')
  await api.linkDispute(imran.link, 'The amount is wrong.', 'I borrowed ₹15,000, not ₹25,000.')
  const meera = await loan('lent', 'Meera Iyer', '9811100015', 10000, 120, 'School fees')
  await confirm(meera.link)
  await api.setLoanRepaid(meera.id, true)
  const sanjay = await loan('lent', 'Sanjay Gupta', '9811100016', 60000, 45, 'Advance for his daughter\'s wedding')
  await confirm(sanjay.link)
  await api.setLoanReminder(sanjay.id, day(10))
  await confirm((await loan('borrowed', 'Anil Mehta', '9811100017', 75000, 15, 'New fridge and counter for the shop')).link)
  await loan('lent', 'Rohit Verma', '9811100018', 8000, 1, 'Bike repair')
  const kiran = await loan('borrowed', 'Kiran Desai', '9811100019', 15000, 150, 'Short of cash for the rent deposit')
  await confirm(kiran.link)
  await api.setLoanRepaid(kiran.id, true)
}
