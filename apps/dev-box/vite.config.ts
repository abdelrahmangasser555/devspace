import { launcherSplashPlugin } from "./launcher-splash-plugin.ts";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), launcherSplashPlugin()],
  clearScreen: false,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("recharts") || id.includes("d3-")) return "recharts";
          if (id.includes("motion")) return "motion";
          if (id.includes("echarts")) return "echarts";
        },
      },
    },
  },
  resolve: {
    extensionAlias: {
      ".js": [".ts", ".tsx", ".js"],
    },
  },
  server: {
    host: "127.0.0.1",
    port: 1421,
    strictPort: true,
  },
});
