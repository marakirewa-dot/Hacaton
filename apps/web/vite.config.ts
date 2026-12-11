import { fileURLToPath } from "node:url";
import legacy from "@vitejs/plugin-legacy";
import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import browserslist from "browserslist";
import { defineConfig } from "vite";

const workspace = fileURLToPath(new URL("../../", import.meta.url));
const targets = browserslist.loadConfig({ path: workspace });
if (!targets) throw new Error("Missing root .browserslistrc");

export default defineConfig({
  plugins: [react(), legacy({ targets })],
  css: { postcss: { plugins: [autoprefixer({ overrideBrowserslist: targets })] } },
  server: { proxy: { "/api": "http://127.0.0.1:8080" } },
});
