import { useState, type ReactNode } from 'react'
import { useStore } from './store'
import { DOCS, TYPES } from './doctypes'
import { useStart } from './owner'
import { Icon } from './ui'

// Adding a file: first the type, then the document, then the photo or PDF. Knowing the document tells us what to read from it.

const ICON: Record<string, string> = { 'Identity document': 'user', 'Insurance policy': 'shield', 'Property paper': 'home', 'Bank or investment': 'bank', 'Agreement': 'note', 'Bill or receipt': 'loans', 'Other': 'file' }

export function useAddSteps(): { body: ReactNode; back?: () => void } {
  const { s, up } = useStore()
  const was = s.draft.file && !s.draft.editing && s.draft.raw?.doc && !s.draft.raw.values ? s.draft : undefined // back from the next page
  const { err, start, note } = useStart()
  const [type, setType] = useState(was?.type ?? '')
  const [doc, setDoc] = useState(was?.raw?.doc ?? '')
  const [skip, setSkip] = useState(false)
  const [over, setOver] = useState(false)
  const step = skip || doc ? 3 : type ? 2 : 1
  const begin = (kind: 'photo' | 'file', to: string, file?: File) => start(kind, to, file, doc ? { type, doc } : undefined)
  const head = (n: number, title: string) => <h2 className="stephead"><i>{n}</i>{title}</h2>
  const done = (n: number, what: string, change: () => void): ReactNode => <button className="stepdone" onClick={change}><i><Icon n="check" size={16} /></i><b>{what}</b><span>Change<span className="sr"> step {n}</span></span></button>
  const back = doc ? () => setDoc('') : type ? () => setType('') : skip ? () => setSkip(false) : undefined
  return { back, body: (
    <div className="steps3">
      {step === 1 && <>
        {head(1, 'What type of file is it?')}
        <div className="typegrid">{TYPES.map(t => <button key={t} onClick={() => setType(t)}><span className="initials"><Icon n={ICON[t]} size={22} /></span><b>{t}</b><small>{Object.keys(DOCS[t]).slice(0, 3).join(', ')}</small></button>)}</div>
        <div className="pair"><button className="btn ghost" onClick={() => setSkip(true)}>I am not sure</button><button className="btn ghost" onClick={() => { up({ draft: {} }); note() }}>Write a note</button></div>
      </>}
      {step > 1 && !skip && done(1, type, () => { setType(''); setDoc('') })}
      {step === 2 && <>
        {head(2, 'Which document is it?')}
        <div className="tray">{Object.keys(DOCS[type]).map(x => <button className="row" key={x} onClick={() => setDoc(x)}><span className="grow"><b>{x}</b><small>{DOCS[type][x].slice(0, 3).map(f => f.label).join(', ')}</small></span><Icon n="next" /></button>)}</div>
      </>}
      {step === 3 && <>
        {skip ? done(1, 'We will find out what it is', () => setSkip(false)) : done(2, doc, () => setDoc(''))}
        {head(3, skip ? 'Add the photo or PDF' : `Add the ${doc.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()).replace(/^aadhaar/, 'Aadhaar')}`)}
        <div className={'dropzone small' + (over ? ' over' : '')} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); begin('file', '/details', e.dataTransfer.files[0]) }}>
          <span className="round"><Icon n="upload" size={28} /></span>
          <small>PDF or picture, up to 8 MB. We read the details from it, and you check them.</small>
          <div className="pair">
            <label className="btn ghost">Take a photo<input type="file" className="sr" accept="image/*" capture="environment" onChange={e => begin('photo', '/photo', e.target.files?.[0])} /></label>
            <label className="btn">Choose a file<input type="file" className="sr" accept="image/*,application/pdf" onChange={e => begin('file', '/details', e.target.files?.[0])} /></label>
          </div>
        </div>
      </>}
      <p role="alert" className="err">{err}</p>
    </div>
  ) }
}
