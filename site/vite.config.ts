import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { familyServer } from './src/server/family.ts'

// Справжня родина лежить у data/ (поза git) і віддається лише сервером: тут – dev-сервером,
// на сервері для родичів – server.ts. Що саме він уміє й хто що може – src/server/family.ts.
// У збірку нічого з цього не потрапляє: плагін працює тільки під час `npm run dev`.
// RODOVID_DATA=<папка> – інша папка з family.ged і media/, напр. копія вигаданої родини для перевірок.
function localFamily(): Plugin {
  const dataDir = process.env.RODOVID_DATA
    ? resolve(process.env.RODOVID_DATA)
    : fileURLToPath(new URL('../data/', import.meta.url))
  const handle = familyServer({ dataDir })
  return {
    name: 'rodovid-local-family',
    apply: 'serve',
    configureServer(server) {
      // Першим, перед адресами Vite: правило доступу (writeAccess) діє для всіх запитів.
      server.middlewares.use((req, res, next) => { void handle(req, res, next) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localFamily()],
})
