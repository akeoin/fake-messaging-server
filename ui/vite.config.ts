import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/auth': 'http://127.0.0.1:9090',
      '/messages': 'http://127.0.0.1:9090',
      '/environments': 'http://127.0.0.1:9090',
      '/settings': 'http://127.0.0.1:9090',
      '/events': {
        target: 'http://127.0.0.1:9090',
        changeOrigin: true,
      },
      '/health': 'http://127.0.0.1:9090',
      '/whatsapp': 'http://127.0.0.1:9090',
    },
  },
})
