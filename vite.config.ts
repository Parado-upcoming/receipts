import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig({
  // getUserMedia (microphone access) only works in a "secure context" — https,
  // or localhost specifically. Other devices join over the LAN IP (not
  // localhost), so without HTTPS here, mic access silently breaks on every
  // device except the host's own machine.
  plugins: [react(), tailwindcss(), basicSsl()],
  server: {
    // Binds to 0.0.0.0 so other devices on the same WiFi/LAN can join a room
    // by opening the host machine's LAN address — needed for the
    // multi-participant room flow (each person's own device, own mic).
    host: true,
    proxy: {
      '/sm-api': {
        target: 'http://localhost:6767',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/sm-api/, ''),
      },
    },
  },
})
