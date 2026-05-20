import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

const port = Number(process.env.PORT ?? 3000);
const basePath = process.env.BASE_PATH ?? "/";

// External Clerk migration: when EXTERNAL_CLERK_PUBLISHABLE_KEY is set, use
// it for the client bundle (overrides any Replit-managed VITE_CLERK_*).
// Also blank out the Replit Clerk proxy URL so the client talks directly to
// the external Clerk Frontend API.
const externalClerkPubKey = process.env.EXTERNAL_CLERK_PUBLISHABLE_KEY;
const clerkDefineEnv: Record<string, string> = {};
if (externalClerkPubKey) {
  clerkDefineEnv["import.meta.env.VITE_CLERK_PUBLISHABLE_KEY"] =
    JSON.stringify(externalClerkPubKey);
  clerkDefineEnv["import.meta.env.VITE_CLERK_PROXY_URL"] =
    JSON.stringify("");
}

export default defineConfig({
  base: basePath,
  define: clerkDefineEnv,
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
