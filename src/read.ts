// Reads the words on a photo or PDF, on the person's own device. Nothing is sent to another service: the reader and its
// English data come from Vault's own site, and only when a file is added.
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import english from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

/** The PDF needs a password (every e-Aadhaar does). `wrong` when one was given. */
export class Locked extends Error { constructor(public wrong: boolean) { super('This PDF has a password.') } }

const PAGES = 3 // ponytail: the details are on the first pages; raise it if a document needs more
const full = (url: string) => new URL(url, location.href).href // the reader runs in a worker, where a relative address means something else

type Box = { x: number; y: number; w: number; h: number } // parts of the picture, 0 to 1
const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 }

async function reader() {
  const { createWorker, OEM } = await import('tesseract.js')
  // The library adds the file name itself, so vite.config.ts keeps this one file's name as it is.
  const worker = await createWorker('eng', OEM.LSTM_ONLY, { workerPath: full(workerPath), corePath: full(corePath), langPath: full(english).replace(/\/[^/]*$/, ''), cacheMethod: 'none' })
  return {
    stop: () => worker.terminate(),
    /** The words, how many of them are surely right, where on the picture they are, and how much their lines slope. */
    read: async (c: HTMLCanvasElement) => {
      const { data } = await worker.recognize(c, {}, { text: true, blocks: true })
      const lines = (data.blocks ?? []).flatMap(b => b.paragraphs).flatMap(p => p.lines)
      const slopes = lines.filter(l => l.text.trim().length > 7).map(l => Math.atan2(l.baseline.y1 - l.baseline.y0, l.baseline.x1 - l.baseline.x0)).sort((a, b) => a - b)
      const sure = lines.flatMap(l => l.words).filter(w => w.confidence > 75 && /[a-z0-9]{3}/i.test(w.text)).map(w => w.bbox)
      const x = Math.min(...sure.map(w => w.x0)) / c.width, y = Math.min(...sure.map(w => w.y0)) / c.height
      return { text: data.text, sure: sure.length, tilt: slopes[slopes.length >> 1] ?? 0, box: { x, y, w: Math.max(...sure.map(w => w.x1)) / c.width - x, h: Math.max(...sure.map(w => w.y1)) / c.height - y } }
    },
  }
}

/** Part of a photo, turned the right way up, in grey, about `long` pixels, with shadows taken out so faint print stays readable. */
function draw(bmp: ImageBitmap, turn: 0 | 90 | 180 | 270, part: Box, long: number, tilt = 0) {
  const side = turn % 180 !== 0, W = side ? bmp.height : bmp.width, H = side ? bmp.width : bmp.height
  const w = part.w * W, h = part.h * H, k = Math.min(3, long / Math.max(w, h)), c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height)
  x.imageSmoothingQuality = 'high'
  x.translate(c.width / 2, c.height / 2); x.rotate(-tilt); x.scale(k, k); x.translate((.5 - part.x - part.w / 2) * W, (.5 - part.y - part.h / 2) * H)
  x.rotate(turn * Math.PI / 180)
  x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2)
  // The light on each spot is what a tiny copy of the picture shows there.
  const light = document.createElement('canvas'), n = 48
  light.width = Math.max(1, Math.round(c.width / n)); light.height = Math.max(1, Math.round(c.height / n))
  const lx = light.getContext('2d')!
  lx.imageSmoothingQuality = 'high'; lx.drawImage(c, 0, 0, light.width, light.height)
  const back = document.createElement('canvas'); back.width = c.width; back.height = c.height
  const bx = back.getContext('2d', { willReadFrequently: true })!
  bx.imageSmoothingQuality = 'high'; bx.drawImage(light, 0, 0, c.width, c.height)
  const p = x.getImageData(0, 0, c.width, c.height), q = bx.getImageData(0, 0, c.width, c.height).data, d = p.data
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, b = q[i] * .3 + q[i + 1] * .59 + q[i + 2] * .11
    d[i] = d[i + 1] = d[i + 2] = Math.min(255, v * 215 / Math.max(b, 24))
  }
  x.putImageData(p, 0, 0)
  return c
}

/** People photograph a card from far away, sideways or upside down: find which way is up, then read the card itself up close. */
async function photo(file: Blob) {
  const bmp = await createImageBitmap(file), r = await reader()
  try {
    const size = Math.max(1800, Math.min(Math.max(bmp.width, bmp.height), 2600))
    let turn: 0 | 90 | 180 | 270 = 0, best = await r.read(draw(bmp, 0, WHOLE, size))
    if (best.sure < 8) for (const t of [90, 270, 180] as const) {
      const x = await r.read(draw(bmp, t, WHOLE, size))
      if (x.sure > best.sure) { best = x; turn = t }
      if (best.sure >= 8) break
    }
    if (!best.sure || (Math.max(best.box.w, best.box.h) > .9 && Math.abs(best.tilt) < .015)) return best.text
    const m = .06, x = Math.max(0, best.box.x - m), y = Math.max(0, best.box.y - m)
    const near = await r.read(draw(bmp, turn, { x, y, w: Math.min(1 - x, best.box.w + 2 * m), h: Math.min(1 - y, best.box.h + 2 * m) }, 2600, best.tilt))
    return near.sure >= best.sure ? near.text + '\n' + best.text : best.text + '\n' + near.text
  } finally { r.stop(); bmp.close() }
}

async function scan(pages: HTMLCanvasElement[]) {
  const r = await reader()
  try {
    let text = ''
    for (const c of pages) text += (await r.read(c)).text + '\n'
    return text
  } finally { r.stop() }
}

async function pdf(file: Blob, password?: string) {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  lib.GlobalWorkerOptions.workerSrc = full(pdfWorker)
  const task = lib.getDocument({ data: await file.arrayBuffer(), password })
  try {
    const doc = await task.promise
    let text = ''
    const scans: HTMLCanvasElement[] = []
    for (let n = 1; n <= Math.min(PAGES, doc.numPages); n++) {
      const page = await doc.getPage(n)
      let y: number | undefined, own = ''
      for (const i of (await page.getTextContent()).items) {
        if (!('str' in i)) continue
        const at = i.transform[5] as number
        if (y !== undefined && Math.abs(at - y) > 3) own += '\n'
        else if (own && !/\s$/.test(own)) own += ' '
        own += i.str; y = at
      }
      if (own.replace(/\s/g, '').length > 40) { text += own + '\n'; continue }
      // No words in the page: it is a scan, so read it as a picture.
      const size = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: 2000 / Math.max(size.width, size.height) })
      const canvas = document.createElement('canvas')
      canvas.width = view.width; canvas.height = view.height
      await page.render({ canvas, viewport: view }).promise
      scans.push(canvas)
    }
    return scans.length ? text + await scan(scans) : text
  } catch (e) {
    if ((e as Error).name === 'PasswordException') throw new Locked(!!password)
    throw e
  } finally { task.destroy() }
}

const done = new WeakMap<File, Promise<string>>() // going back a step does not read the same file twice
export function readText(file: File, password?: string): Promise<string> {
  const old = done.get(file)
  if (old) return old
  const late = new Promise<never>((_, no) => setTimeout(no, 90_000, new Error('Reading took too long.'))) // the reader can hang without an error
  const p = Promise.race([late, file.type === 'application/pdf' ? pdf(file, password) : photo(file)])
  done.set(file, p)
  p.catch(() => done.delete(file))
  return p
}
