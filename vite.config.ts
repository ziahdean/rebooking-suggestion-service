import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

/** Other websites open in the same browser must not be able to reach /rebooking-service, because the proxy adds the secret. */
const sameOriginOnly: Plugin = {
  name: "same-origin-only",
  configureServer(server) {
    server.middlewares.use("/rebooking-service", (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host === req.headers.host) return next();
      res.statusCode = 403;
      res.end();
    });
  },
};

export default defineConfig(({ mode }) => {
  // Real environment values win over .env, so the demo can point somewhere else.
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const target = env.SERVICE_URL || `${env.SUPABASE_URL}/functions/v1/suggest-rebooking`;
  if (!env.SERVICE_SECRET || !/^https?:/.test(target))
    throw new Error("Set SUPABASE_URL (or SERVICE_URL) and SERVICE_SECRET in .env. See README.md.");
  const url = new URL(target);
  return {
    root: "page",
    plugins: [react(), sameOriginOnly],
    // The names below stay on this computer. None of them is sent to the browser.
    envPrefix: "PAGE_PUBLIC_",
    server: {
      host: "127.0.0.1",
      port: 5173,
      proxy: {
        "/rebooking-service": {
          target: url.origin,
          changeOrigin: true,
          rewrite: () => url.pathname,
          headers: { "x-service-secret": env.SERVICE_SECRET },
        },
      },
    },
  };
});
