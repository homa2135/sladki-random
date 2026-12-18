import { defineConfig, type ProxyOptions } from 'vite'

// Browser code always uses a relative URL; only the dev server talks to loopback.
const proxy: Record<string, ProxyOptions> = {
  '/api/party': {
    target: process.env.PARTY_PROXY || 'http://127.0.0.1:8787',
    changeOrigin: false,
    configure: (server) => {
      server.on('proxyReq', (outgoing, incoming) => {
        const origin = incoming.headers.origin
        // Same-origin preview/dev requests need no CORS origin at the backend.
        // Preserve every cross-origin value so the API can reject it normally.
        if (origin && incoming.headers.host) {
          try {
            if (new URL(origin).host === incoming.headers.host) outgoing.removeHeader('origin')
          } catch {
            // Leave malformed origins untouched for the backend to reject.
          }
        }
      })
    },
  },
}

export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'], proxy },
  preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app'], proxy },
})
