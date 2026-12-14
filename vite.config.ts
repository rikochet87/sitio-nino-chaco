import { defineConfig } from 'vite'

// BASE permite publicarlo en una subcarpeta, por ejemplo en GitHub Pages: BASE=/sitio-nino-chaco/
export default defineConfig({
  base: process.env.BASE ?? '/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
})
