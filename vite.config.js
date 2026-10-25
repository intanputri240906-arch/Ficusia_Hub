import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
// In development the API runs separately (npm run server on :3000) and is proxied.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000', '/uploads': 'http://localhost:3000' } },
})
