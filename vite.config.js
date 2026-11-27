const { defineConfig, loadEnv } = require("vite");
const react = require("@vitejs/plugin-react").default;
const tailwind = require("@tailwindcss/vite").default;

module.exports = defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiBase = process.env.VITE_API_BASE_URL || env.VITE_API_BASE_URL;

  // Vercel must never silently build a production frontend pointed at its own
  // static origin or the local development proxy.
  if (process.env.VERCEL === "1") {
    let apiUrl;
    try { apiUrl = new URL(apiBase); }
    catch { throw new Error("Set VITE_API_BASE_URL to the HTTPS Render API URL ending in /api in Vercel project settings."); }
    if (apiUrl.protocol !== "https:" || ["localhost", "127.0.0.1", "::1"].includes(apiUrl.hostname)) {
      throw new Error("VITE_API_BASE_URL must be a public HTTPS backend URL in Vercel.");
    }
    if (!apiUrl.pathname.replace(/\/$/, "").endsWith("/api")) {
      throw new Error("VITE_API_BASE_URL must end in /api in Vercel project settings.");
    }
  }

  return {
    plugins: [react(), tailwind()],
    server: {
      proxy: {
        "/api": "http://localhost:5000",
        "/health": "http://localhost:5000",
      },
    },
    test: { hookTimeout: 120000, testTimeout: 20000 },
  };
});
