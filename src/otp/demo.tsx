import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans/standard.css'
import '../styles.css'
import './demo.css'
import { OtpVerification, type VerifyResult } from './OtpVerification'

document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'light'

// A stand-in for the server. Like the real one, it counts the attempts itself and refuses a used-up code.
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
let left = 3
const api = {
  async verify(code: string): Promise<VerifyResult> {
    await wait(900)
    if (!navigator.onLine) throw new Error('offline')
    if (left > 0 && code === '482916') return { ok: true }
    left = Math.max(0, left - 1)
    return { ok: false, attemptsLeft: left }
  },
  async resend() { await wait(400); left = 3 },
}

function Demo() {
  const [run, setRun] = useState(0)
  return (
    <main className="otpdemo">
      <OtpVerification key={run} onVerify={api.verify} onResend={api.resend} onContinue={() => { left = 3; setRun(r => r + 1) }} />
      <p>482916 is accepted. Any other code is refused. The demo then starts again by itself.</p>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>)
