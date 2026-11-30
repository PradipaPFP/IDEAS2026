import { defineConfig } from 'vite'

// Data is served statically from /public/data (built by tools/build_data.py),
// so NO backend or Docker is needed to run the dashboard locally.
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    watch: { usePolling: true }
  }
})
