import { defineConfig, type Plugin } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

function webHttpRequestLogger(): Plugin {
  return {
    name: 'daisuki-web-http-logger',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? '/'
        const path = rawUrl.split('?')[0] || '/'
        const isAssetOrInternal =
          path.startsWith('/@') ||
          path.startsWith('/__') ||
          path.startsWith('/node_modules') ||
          path.startsWith('/src/') ||
          path.startsWith('/api/') ||
          /\.(?:js|mjs|ts|tsx|css|map|png|jpg|jpeg|svg|ico|woff2?|json)$/i.test(path)

        const started = performance.now()
        res.on('finish', () => {
          const status = res.statusCode || 200
          if (isAssetOrInternal && status < 400) return
          const duration = (performance.now() - started).toFixed(1)
          const method = (req.method ?? 'GET').padEnd(6)
          console.log(`[HTTP] ${method} ${path} ${status} (${duration}ms)`)
        })
        next()
      })
    },
  }
}

const apiProxy = {
  '/api': {
    target: 'http://localhost:3001',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^(\/api)+/, '') || '/',
    timeout: 0,
    proxyTimeout: 0,
  },
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: {
      clientPort: 3000,
    },
    proxy: apiProxy,
    fs: {
      allow: ['../..'],
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    proxy: apiProxy,
  },
  plugins: [
    webHttpRequestLogger(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
