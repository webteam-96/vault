import { motion } from 'motion/react'

// Fixed, evenly spread directions with a little variation: a random set can clump, and this never does.
const BITS = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.11
  const far = 74 + ((i * 37) % 50)
  return { x: Math.cos(angle) * far, y: Math.sin(angle) * far * 0.86, kind: ['dot', 'ring', 'star'][i % 3], size: 6 + ((i * 5) % 6), delay: ((i * 7) % 5) * 0.018, turn: i % 2 ? 90 : -90 }
})

export function SuccessBurst() {
  return (
    <div className="otpv-burst" aria-hidden="true">
      {[0, 0.14].map(d => <motion.i key={d} className="otpv-ripple" initial={{ scale: 0.7, opacity: 0.7 }} animate={{ scale: 2.1, opacity: 0 }} transition={{ duration: 0.9, delay: d, ease: 'easeOut' }} />)}
      {BITS.map((b, i) => (
        <motion.svg key={i} viewBox="0 0 12 12" style={{ width: b.size, height: b.size, margin: -b.size / 2 }}
          initial={{ x: 0, y: 0, scale: 0, opacity: 1, rotate: 0 }} animate={{ x: b.x, y: b.y, scale: [0, 1.15, 0.7], opacity: [1, 1, 0], rotate: b.turn }}
          transition={{ duration: 0.9, delay: b.delay, ease: [0.16, 0.8, 0.3, 1] }}>
          {b.kind === 'dot' ? <circle cx="6" cy="6" r="4" fill="#34D065" /> : b.kind === 'ring' ? <circle cx="6" cy="6" r="4" fill="none" stroke="#1FA84A" strokeWidth="2" />
            : <path d="M6 0c.6 3.6 2.4 5.4 6 6-3.6.6-5.4 2.4-6 6-.6-3.6-2.4-5.4-6-6 3.6-.6 5.4-2.4 6-6Z" fill="#7BEB9C" />}
        </motion.svg>
      ))}
    </div>
  )
}
