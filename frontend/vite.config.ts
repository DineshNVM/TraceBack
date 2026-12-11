import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5199, strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.RR_API_PORT ?? 8765}`, changeOrigin: false } },
  },
})
