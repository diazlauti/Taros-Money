import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// Lector de tickets (src/lectorTexto.js): tesseract.js necesita su worker y
// su motor (wasm) como archivos sueltos, y pdf.js su worker. Se sirven desde /ocr/ (de la propia
// app, no de otra página) copiándolos de node_modules, así quedan siempre en
// la misma versión que la librería. El español (spa.traineddata.gz) está en
// public/ocr/. Nada de esto entra en la app de entrada: baja la primera vez
// que alguien toca «Escanear ticket».
const require = createRequire(import.meta.url)
const ARCHIVOS_OCR = {
  'worker.min.js': join(dirname(require.resolve('tesseract.js/package.json')), 'dist/worker.min.js'),
  ...Object.fromEntries(
    ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map(
      (f) => [f, join(dirname(require.resolve('tesseract.js-core/package.json')), f)],
    ),
  ),
  // PDFs (pdf.js): el worker que saca el texto. La versión "legacy" anda
  // también en celulares con el navegador un poco viejo.
  'pdf.worker.min.mjs': join(dirname(require.resolve('pdfjs-dist/package.json')), 'legacy/build/pdf.worker.min.mjs'),
}
function lectorOcr() {
  return {
    name: 'lector-ocr',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const archivo = ARCHIVOS_OCR[(req.url || '').replace(/^\/ocr\//, '').split('?')[0]]
        if (!req.url?.startsWith('/ocr/') || !archivo) return next()
        res.setHeader('Content-Type', 'text/javascript')
        res.end(readFileSync(archivo))
      })
    },
    generateBundle() {
      for (const [nombre, archivo] of Object.entries(ARCHIVOS_OCR)) {
        this.emitFile({ type: 'asset', fileName: `ocr/${nombre}`, source: readFileSync(archivo) })
      }
    },
  }
}

// Número de versión: 1.DÍA.MES.HORA.MINUTOS, con la hora de Argentina del
// momento en que se publica (ej. 1.27.10.3.16 = 27/10 a las 3:16). Sale solo
// en cada publicación; para pasar a 2 se cambia VERSION_PRINCIPAL.
const VERSION_PRINCIPAL = 1
function numeroDeVersion(fecha = new Date()) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: 'numeric',
      month: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(fecha)
      .map((p) => [p.type, p.value]),
  )
  return `${VERSION_PRINCIPAL}.${partes.day}.${partes.month}.${Number(partes.hour)}.${partes.minute}`
}

// https://vite.dev/config/
export default defineConfig({
  // Número de versión, para mostrarlo en Configuración › Ayuda.
  define: {
    __NUMERO_VERSION__: JSON.stringify(numeroDeVersion()),
  },
  plugins: [
    react(),
    lectorOcr(),
    VitePWA({
      // "prompt": la versión nueva queda esperando y la app muestra «Hay una
      // versión nueva · Actualizar» (src/actualizacion.js). Así no cambia de
      // golpe mientras cargás algo, y en el iPhone instalado se entera.
      registerType: 'prompt',
      injectRegister: false,
      // El service worker no guarda llamadas a la API: sólo el shell de la
      // app (HTML/JS/CSS/íconos), así abre instantáneo y sin internet. La
      // última copia de los datos la guarda la app (src/sinConexion.js).
      workbox: {
        // El lector de tickets no se baja con la app: solo si lo usás.
        globIgnores: ['ocr/**', 'assets/pdf.min-*.js'],
        navigateFallbackDenylist: [/\/api\//, /^\/\.netlify\//, /^\/privacidad\.html/, /^\/terminos\.html/],
        // Avisos push con la app cerrada (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // La letra (Google Fonts) y los íconos (Phosphor, de unpkg) vienen de
        // afuera: se guardan la primera vez, así sin internet no desaparecen.
        // Los datos no van acá: los guarda la app (src/sinConexion.js).
        runtimeCaching: [
          // El lector de tickets: la primera vez que se usa queda guardado,
          // así después escanea sin internet.
          {
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              (url.pathname.startsWith('/ocr/') || url.pathname.startsWith('/assets/pdf.min-')),
            handler: 'CacheFirst',
            options: { cacheName: 'lector-tickets', cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'letra-css' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com' || url.origin === 'https://unpkg.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'letra-e-iconos',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 30, maxAgeSeconds: 365 * 24 * 60 * 60 },
            },
          },
        ],
      },
      manifest: {
        name: 'Taros Money',
        short_name: 'Taros Money',
        description: 'Gastos e ingresos conectados a la planilla de Google Sheets.',
        lang: 'es',
        start_url: '/',
        display: 'standalone',
        background_color: '#1a1f45',
        theme_color: '#1a1f45',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Mantener apretado el ícono de la app (Android, y escritorio en
        // Chrome/Edge) muestra estos atajos: abren el formulario directo.
        shortcuts: [
          { name: 'Nuevo gasto', short_name: 'Gasto', url: '/?nuevo=gasto', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Nuevo ingreso', short_name: 'Ingreso', url: '/?nuevo=ingreso', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
    }),
  ],
})
