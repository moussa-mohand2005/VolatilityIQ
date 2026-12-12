import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { API_PROXY_TARGET = 'http://127.0.0.1:8000' } = loadEnv(mode, process.cwd(), 'API_PROXY_')

  return {
    define: { global: 'globalThis' },
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': API_PROXY_TARGET,
        '/health': API_PROXY_TARGET,
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
    },
  }
})
