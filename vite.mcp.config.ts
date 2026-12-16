import { defineConfig } from 'vite'

// Builds the Node MCP server (mcp/server.ts) separately from the extension.
export default defineConfig({
  build: {
    ssr: 'mcp/server.ts',
    copyPublicDir: false,
    outDir: 'dist-mcp',
    emptyOutDir: true,
    target: 'node20',
    rollupOptions: {
      output: { entryFileNames: 'chameleon-mcp.js' },
    },
  },
})
