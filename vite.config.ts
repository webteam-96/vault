import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { rollupOptions: { input: ['index.html', 'web.html', 'otp.html'], output: { assetFileNames: a => a.names?.some(n => n.endsWith('.gz')) ? 'assets/[name][extname]' : 'assets/[name]-[hash][extname]' } } }, // mobile app (/), web application (/web.html), code card demo (/otp.html)
  server: { proxy: { '/api': 'http://localhost:5052' } },
})
