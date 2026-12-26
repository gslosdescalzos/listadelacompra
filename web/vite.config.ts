import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  // ExcelJS pesa, pero solo se descarga al importar o exportar.
  build: { chunkSizeWarningLimit: 1100 },
})
