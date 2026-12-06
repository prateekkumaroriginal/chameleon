import path from 'path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { build, defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.json'

// The MCP helper runs in Node outside the browser. Ship it with the extension so
// the MCP page can offer it as a setup file and the folder loaded in Chrome can register it.
function mcpHostBundle(): Plugin {
  return {
    name: 'chameleon-mcp-host-bundle',
    apply: 'build',
    async generateBundle() {
      for (const [entry, fileName] of [['main.ts', 'mcp/host.mjs'], ['install.ts', 'mcp/install.mjs']]) {
        const result = await build({
          configFile: false, publicDir: false, logLevel: 'error',
          build: {
            write: false, target: 'node20', ssr: fileURLToPath(new URL(`./mcp-host/${entry}`, import.meta.url)),
            rollupOptions: { output: { format: 'es' } },
          },
        })
        const outputs = Array.isArray(result) ? result : [result]
        const chunk = outputs.flatMap(output => 'output' in output ? output.output : []).find(file => file.type === 'chunk')
        if (!chunk || chunk.type !== 'chunk') throw new Error(`MCP helper bundle ${entry} was not generated.`)
        this.emitFile({ type: 'asset', fileName, source: chunk.code })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [['babel-plugin-react-compiler']],
      },
    }),
    tailwindcss(),
    crx({ manifest }),
    mcpHostBundle(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
