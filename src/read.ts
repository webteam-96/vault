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

async function ocr(images: HTMLCanvasElement[]) {
  const { createWorker, OEM } = await import('tesseract.js')
  // The library adds the file name itself, so vite.config.ts keeps this one file's name as it is.
  const worker = await createWorker('eng', OEM.LSTM_ONLY, { workerPath: full(workerPath), corePath: full(corePath), langPath: full(english).replace(/\/[^/]*$/, ''), cacheMethod: 'none' })
  try {
    let text = ''
    for (const i of images) text += (await worker.recognize(i)).data.text + '\n'
    return text
  } finally { worker.terminate() }
}

/** Small photos are enlarged and huge ones reduced: the reader needs letters about 30 pixels tall. */
async function picture(file: Blob) {
  const bmp = await createImageBitmap(file)
  const long = Math.max(bmp.width, bmp.height), k = Math.min(3, Math.max(1800, Math.min(long, 2600)) / long)
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height)
  x.filter = 'grayscale(1)'
  x.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c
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
    return scans.length ? text + await ocr(scans) : text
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
  const p = Promise.race([late, file.type === 'application/pdf' ? pdf(file, password) : picture(file).then(c => ocr([c]))])
  done.set(file, p)
  p.catch(() => done.delete(file))
  return p
}
