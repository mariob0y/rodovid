import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { build, defineConfig, type Plugin } from 'vite'
import { appFileList } from './src/offline/cacheRules.ts'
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

/**
 * Service worker для роботи без інтернету (src/offline/sw.ts) – окремим файлом dist/sw.js, уже після збірки сайту:
 * йому потрібен список усіх файлів збірки, а версія (геш їхнього вмісту) змінюється з кожною новою збіркою.
 * Окрема збірка, бо service worker – один звичайний скрипт, без import зі спільних частин сайту.
 * Лише в `npm run build`: під час розробки service worker не реєструється (src/offline/register.ts).
 */
function serviceWorker(): Plugin {
  let root = '', outDir = ''
  return {
    name: 'rodovid-service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root
      outDir = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const names = (await readdir(outDir, { recursive: true, withFileTypes: true }))
        .filter(d => d.isFile())
        .map(d => relative(outDir, join(d.parentPath, d.name)))
      const files = appFileList(names)
      const hash = createHash('sha256')
      for (const f of files) hash.update(f).update(await readFile(join(outDir, '.' + f)))
      const version = hash.digest('hex').slice(0, 12)
      await build({
        configFile: false,
        root,
        logLevel: 'warn',
        build: {
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          lib: { entry: resolve(root, 'src/offline/sw.ts'), formats: ['iife'], name: 'rodovidServiceWorker', fileName: () => 'sw.js' },
          rolldownOptions: { output: { banner: `self.__RODOVID_BUILD__=${JSON.stringify({ version, files })};` } },
        },
      })
    },
  }
}

/**
 * Розкодувальники pdf.js для шарів у форматах CCITT, JBIG2 і JPEG 2000: у сканах ними бувають збережені самі літери.
 * pdf.js бере їх за адресою <wasmUrl><назва файлу> (DocumentViewer.tsx), тому назви без хешу, а в папці – версія.
 * Папка починається з assets/pdf, тож service worker її не зберігає (appFileList у cacheRules.ts).
 */
function pdfDecoders(): Plugin {
  const dir = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
  const names = ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']
  const base = async () => `assets/pdf-${(JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { version: string }).version}/`
  return {
    name: 'rodovid-pdf-decoders',
    async generateBundle() {
      for (const name of names) this.emitFile({ type: 'asset', fileName: await base() + name, source: await readFile(join(dir, 'wasm', name)) })
    },
    async configureServer(server) {
      const prefix = '/' + await base()
      server.middlewares.use((req, res, next) => {
        const name = names.find(n => req.url?.split('?')[0] === prefix + n)
        if (!name) return next()
        readFile(join(dir, 'wasm', name)).then(js => {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
          res.end(js)
        }, next)
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localFamily(), pdfDecoders(), serviceWorker()],
})
