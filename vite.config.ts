import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import { build, defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.json'
import { MCP_HELPER_PATH, MCP_INSTALLER_PATH } from './src/config'

// The MCP helper runs in Node, outside the browser. Ship it inside the extension
// so the Agents page can hand it to the user as a setup file.
function mcpHelperBundle(): Plugin {
  return {
    name: 'chameleon-mcp-helper-bundle',
    apply: 'build',
    async generateBundle() {
      const entries = { 'main.ts': MCP_HELPER_PATH, 'install.ts': MCP_INSTALLER_PATH }
      for (const [entry, fileName] of Object.entries(entries)) {
        const result = await build({
          configFile: false,
          publicDir: false,
          logLevel: 'error',
          build: {
            write: false,
            target: 'node20',
            ssr: path.resolve(__dirname, 'mcp-host', entry),
            rollupOptions: { output: { format: 'es' } },
          },
        })
        const outputs = Array.isArray(result) ? result : [result]
        const chunk = outputs
          .flatMap((output) => ('output' in output ? output.output : []))
          .find((file) => file.type === 'chunk')
        if (!chunk) throw new Error(`MCP helper bundle ${entry} was not generated.`)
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
    mcpHelperBundle(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
