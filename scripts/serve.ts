import { createServer } from "node:http";
import { handle, type Settings } from "../service/handler.ts";

/** Runs the rebooking service on this computer, with the same handler as the Edge Function. */
export function serve(settings: Settings, port: number): Promise<void> {
  return new Promise((done) =>
    createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const answer = await handle(
        new Request("http://localhost/suggest-rebooking", {
          method: req.method,
          headers: { "x-service-secret": String(req.headers["x-service-secret"] ?? "") },
          body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
        }),
        settings,
      );
      res.writeHead(answer.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(await answer.text());
    }).listen(port, "127.0.0.1", done),
  );
}
