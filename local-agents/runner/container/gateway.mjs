// The only way out of the agents' network. It passes two things and refuses the rest:
//   /claude/v1/messages  to Claude. The sign-in token is added here, so no agent ever has it.
//   /npm/...             downloads from the npm registry, and its check for known holes in
//                        packages (pnpm audit). Nothing can be published.
import { createServer } from "node:http";
import { Readable } from "node:stream";

const CLAUDE = process.env.CLAUDE_UPSTREAM ?? "https://api.anthropic.com";
const NPM = "https://registry.npmjs.org";
const token = process.env.CLAUDE_TOKEN ?? "";
const CLAUDE_PATHS = new Set(["/v1/messages", "/v1/messages/count_tokens"]);
const AUDIT =
  /^\/npm\/-\/npm\/v1\/security\/(audits(\/quick)?|advisories\/bulk)$/;
const DROP = new Set([
  "host",
  "connection",
  "content-length",
  "authorization",
  "x-api-key",
  "accept-encoding",
  "transfer-encoding",
]);
const DROP_BACK = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "transfer-encoding",
]);

function route(request) {
  const url = new URL(request.url ?? "/", "http://gateway");
  if (url.pathname.startsWith("/claude/")) {
    const path = url.pathname.slice("/claude".length);
    if (request.method === "POST" && CLAUDE_PATHS.has(path))
      return { target: `${CLAUDE}${path}${url.search}`, claude: true };
  }
  if (
    url.pathname.startsWith("/npm/") &&
    (request.method === "GET" ||
      request.method === "HEAD" ||
      (request.method === "POST" && AUDIT.test(url.pathname)))
  )
    return {
      target: `${NPM}${url.pathname.slice("/npm".length)}`,
      claude: false,
    };
  return null;
}

createServer(async (request, response) => {
  const found = route(request);
  if (!found) {
    const asked = JSON.stringify(String(request.url).slice(0, 200));
    console.log(`refused ${request.method} ${asked}`);
    response.writeHead(403).end("Not allowed from here\n");
    return;
  }
  const abort = new AbortController();
  response.on("close", () => abort.abort());
  try {
    const headers = Object.fromEntries(
      Object.entries(request.headers).filter(([name]) => !DROP.has(name)),
    );
    if (found.claude) headers.authorization = `Bearer ${token}`;
    const answer = await fetch(found.target, {
      method: request.method,
      headers,
      body: request.method === "POST" ? Readable.toWeb(request) : undefined,
      duplex: "half",
      redirect: "error",
      signal: abort.signal,
    });
    const back = Object.fromEntries(
      [...answer.headers].filter(([name]) => !DROP_BACK.has(name)),
    );
    const isJson = (answer.headers.get("content-type") ?? "").includes("json");
    response.writeHead(answer.status, back);
    if (!answer.body) response.end();
    else if (!found.claude && isJson) {
      // Package details name the registry's own address for downloads: point them back here.
      const here = `http://${request.headers.host}/npm/`;
      response.end((await answer.text()).replaceAll(`${NPM}/`, here));
    } else
      Readable.fromWeb(answer.body)
        .on("error", () => response.destroy())
        .pipe(response);
  } catch {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  }
}).listen(8080, () => console.log("gateway ready"));
process.on("SIGTERM", () => process.exit(0));
