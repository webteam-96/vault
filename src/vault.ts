// The owner's real vault: loads it from the API, opens sealed items on this device, and saves new ones.
import * as api from './api'
import { fromBase64, newItemKey, open, openSharedKey, seal, shareItemKey, toBase64, unwrapItemKey, wrapItemKey } from './crypto'
import type { Draft, FamilyView, Item, Member, Who } from './store'

const utf8 = (s: string) => new TextEncoder().encode(s)
type Body = { title: string; type: string; fields: [string, string][]; raw?: Item['raw'] }
const bodyOf = (d: Draft) => JSON.stringify({ title: d.title ?? '', type: d.type ?? 'Document', fields: d.fields ?? [], raw: d.raw } satisfies Body)

const need = () => { if (!api.keys) throw new Error('Your vault is locked. Sign in again.'); return api.keys }
const publicKeys = (members: Member[]) => new Map(members.filter(m => m.publicKey).map(m => [m.id, m.publicKey!]))

// One entry per chosen member. A member who has joined gets the item key wrapped for them; the server holds it until release.
const shares = (itemKey: CryptoKey, ids: string[], members: Member[]) => {
  const pk = publicKeys(members)
  return Promise.all(ids.map(async id => ({ id, wrappedKey: pk.has(id) ? await shareItemKey(itemKey, pk.get(id)!) : null })))
}

export async function loadVault(): Promise<{ items: Item[]; members: Member[] }> {
  const { vaultKey } = need()
  const [rawItems, rawMembers] = await Promise.all([api.getItems(), api.getMembers()])
  const members: Member[] = rawMembers.map(m => ({ id: m.id, name: m.name, relation: m.relation, phone: m.phone, joined: m.joined, publicKey: m.publicKey ?? undefined }))
  const pk = publicKeys(members)

  const items = await Promise.all(rawItems.map(async (r): Promise<Item> => {
    const base = { id: r.id, kind: r.kind, tab: r.tab, sealed: r.sealed, who: r.who, members: r.members.map(m => m.id), reminder: r.reminder ?? undefined, wrappedKey: r.wrappedKey ?? undefined, hasFile: r.hasFile, fileName: r.fileName ?? undefined, fileType: r.fileType ?? undefined }
    try {
      const itemKey = r.sealed ? await unwrapItemKey(vaultKey, r.wrappedKey!) : undefined
      const body = JSON.parse(itemKey ? new TextDecoder().decode(await open(itemKey, fromBase64(r.body))) : r.body) as Body
      // Someone who was invited when this was sealed has since joined: give them their copy of the key now.
      if (itemKey && r.members.some(m => !m.hasKey && pk.has(m.id))) await api.setAccess(r.id, r.who, await shares(itemKey, base.members, members))
      return { ...base, title: body.title, type: body.type, fields: body.fields ?? [], raw: body.raw }
    } catch {
      return { ...base, title: 'This item could not be opened', type: 'Unreadable', fields: [] }
    }
  }))
  return { items, members }
}

export async function saveItem(d: Draft, sealed: boolean, members: Member[]): Promise<string> {
  const { vaultKey } = need()
  const who: Who = d.who ?? 'me'
  const picked = who === 'me' ? [] : d.members ?? []
  const body = bodyOf(d)
  const file = d.file ? new Uint8Array(await d.file.arrayBuffer()) : undefined
  const common = { tab: d.tab ?? 'family', kind: d.kind ?? 'note', who, fileName: d.file?.name ?? null, fileType: d.file?.type || null }

  if (!sealed) {
    return (await api.addItem({ ...common, sealed: false, body, wrappedKey: null, reminder: d.reminder ?? null, file: file ? toBase64(file) : null, members: picked.map(id => ({ id })) })).id
  }
  const itemKey = await newItemKey()
  return (await api.addItem({
    ...common, sealed: true, reminder: null,
    body: toBase64(await seal(itemKey, utf8(body))),
    wrappedKey: await wrapItemKey(vaultKey, itemKey),
    file: file ? toBase64(await seal(itemKey, file)) : null,
    members: await shares(itemKey, picked, members),
  })).id
}

export async function changeAccess(item: Item, who: Who, ids: string[], members: Member[]) {
  const picked = who === 'me' ? [] : ids
  if (!item.sealed) return api.setAccess(item.id, who, picked.map(id => ({ id })))
  return api.setAccess(item.id, who, await shares(await unwrapItemKey(need().vaultKey, item.wrappedKey!), picked, members))
}

/** What to save when a file is given to these people, or nothing if that is how it already is. */
export function accessChange(i: Readonly<{ who: Who; members: readonly string[] }>, ids: string[], when: Who = i.who): { who: Who; ids: string[] } | undefined {
  const who: Who = !ids.length ? 'me' : when === 'me' ? 'now' : when, had = i.who === 'me' ? [] : i.members
  return who === i.who && ids.length === had.length && ids.every(x => had.includes(x)) ? undefined : { who, ids }
}

/** Someone else's file must never open as a web page here, where it could run code. Anything but a picture or PDF is downloaded. */
export const safeType = (type?: string | null) => (type && /^(image\/[\w.+-]+|application\/pdf)$/.test(type) ? type : 'application/octet-stream')

/** The item's photo or file, opened on this device if it is sealed. The caller revokes the URL. */
export async function fileUrl(item: Item): Promise<string> {
  let bytes: Uint8Array = item.shared ? await api.getFamilyFile(item.id) : await api.getFile(item.id)
  if (item.sealed) bytes = await open(item.shared ? await openSharedKey(need().privateKey, item.shareKey!) : await unwrapItemKey(need().vaultKey, item.wrappedKey!), bytes)
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: safeType(item.fileType) }))
}

/** Saves edited details. The file, the item key and who sees it stay as they are. */
export async function updateItem(item: Item, d: Draft) {
  const body = item.sealed ? toBase64(await seal(await unwrapItemKey(need().vaultKey, item.wrappedKey!), utf8(bodyOf(d)))) : bodyOf(d)
  return api.editItem(item.id, { tab: d.tab ?? item.tab, body, reminder: item.sealed ? null : d.reminder ?? null })
}

// Sealed items are opened on this device, so their names can be searched here; what is inside them is left out.
export const matches = (i: Item, q: string) =>
  [i.title, i.type, ...(i.sealed ? [] : i.fields.map(f => f[1]))].join(' ').toLowerCase().includes(q.trim().toLowerCase())

/** What other owners have shared with this person, opened on this device with this person's own key. */
export async function loadFamily(): Promise<FamilyView[]> {
  const { privateKey } = need()
  return Promise.all((await api.getFamily()).map(async f => ({
    ...f, claim: f.claim ?? undefined,
    items: await Promise.all(f.items.map(async (r): Promise<Item> => {
      const base = { id: r.id, kind: r.kind, tab: r.tab, sealed: r.sealed, who: r.who, members: [], hasFile: r.hasFile, fileName: r.fileName ?? undefined, fileType: r.fileType ?? undefined, shared: true, shareKey: r.wrappedKey ?? undefined }
      // No key copy: this person joined after the item was sealed and the owner has not opened their vault since.
      if (r.sealed && !r.wrappedKey) return { ...base, hasFile: false, title: 'A sealed item', type: 'Your key for this item is not ready. Contact Vault support.', fields: [] }
      try {
        const key = r.sealed ? await openSharedKey(privateKey, r.wrappedKey!) : undefined
        const body = JSON.parse(key ? new TextDecoder().decode(await open(key, fromBase64(r.body))) : r.body) as Body
        return { ...base, title: body.title, type: body.type, fields: body.fields ?? [] }
      } catch {
        return { ...base, hasFile: false, title: 'This item could not be opened', type: 'Unreadable', fields: [] }
      }
    })),
  })))
}
