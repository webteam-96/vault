import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { rollupOptions: { input: ['index.html', 'web.html'] } }, // two apps: mobile (/) and web application (/web.html)
  server: { proxy: { '/api': 'http://localhost:5052' } },
})
