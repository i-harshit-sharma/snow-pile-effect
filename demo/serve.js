// Static server for the demo: browsers don't load ES modules from file://.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

function find(path) {
  if (path === "/") return ["demo/index.html", "text/html"];
  if (/^\/dist\/\w+\.js$/.test(path)) return [path.slice(1), "text/javascript"];
}
const port = Number(process.env.PORT ?? 5173);

createServer(async (req, res) => {
  const file = find(new URL(req.url, "http://localhost").pathname);
  if (!file) return res.writeHead(404).end();
  const body = await readFile(new URL(`../${file[0]}`, import.meta.url)).catch(() => null);
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": `${file[1]}; charset=utf-8`, "cache-control": "no-store" });
  res.end(body);
}).listen(port, "127.0.0.1", () => console.log(`Demo: http://localhost:${port}`));
