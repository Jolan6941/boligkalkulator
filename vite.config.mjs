import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Frontend kjører på 5173, /api proxes til backend på 3001
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
