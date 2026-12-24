import { useState } from 'react'
import { putPhoto } from './api'
import { toBase64 } from './crypto'
import { Icon } from './ui'

/** A picture cut to a 256 px square JPEG (about 20 KB), so any camera photo fits. Redrawing it also drops the place it was taken. */
async function shrink(file: File) {
  const pic = await createImageBitmap(file).catch(() => { throw new Error('This picture could not be opened. Choose a JPG or PNG.') })
  const side = Math.min(pic.width, pic.height), c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256) // behind see-through pictures
  g.drawImage(pic, (pic.width - side) / 2, (pic.height - side) / 2, side, side, 0, 0, 256, 256)
  pic.close()
  const jpg = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', .85))
  if (!jpg) throw new Error('This picture could not be opened. Choose a JPG or PNG.')
  return toBase64(new Uint8Array(await jpg.arrayBuffer()))
}

/** The round picture, or the person's initials when there is none. */
export const Face = ({ photo, initials }: { photo?: string | null; initials: string }) =>
  photo ? <img className="face" src={'data:image/jpeg;base64,' + photo} alt="" /> : <>{initials}</>

/** Upload, change and remove. Each one saves at once. */
export function PhotoField({ photo, initials, onSaved }: { photo?: string | null; initials: string; onSaved: (photo: string | null) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const put = async (make: () => Promise<string | null>) => {
    setBusy(true); setErr('')
    try { const p = await make(); await putPhoto(p); onSaved(p) } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="photofield">
      <span className="initials"><Face photo={photo} initials={initials} /></span>
      <div>
        <b>Profile photo</b>
        <div className="photobtns">
          <label className="btn ghost small"><Icon n="camera" size={18} />{busy ? 'Saving…' : photo ? 'Change photo' : 'Upload photo'}
            <input type="file" className="sr" accept="image/*" disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) put(() => shrink(f)) }} />
          </label>
          {photo && <button type="button" className="btn ghost small" disabled={busy} onClick={() => put(async () => null)}>Remove</button>}
        </div>
        <small>Only you see this photo in Vault.</small>
        <p role="alert" className="err">{err}</p>
      </div>
    </div>
  )
}
