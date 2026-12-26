#!/usr/bin/env node
// Stands in for the `tailscale` command. FAKE_TAILSCALE is a folder with its state, and the
// names and shapes are the ones of the real command's `--json` answers.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const folder = process.env.FAKE_TAILSCALE ?? "";
const file = path.join(folder, "state.json");
const state = JSON.parse(readFileSync(file, "utf8"));
const args = process.argv.slice(2);
appendFileSync(path.join(folder, "calls.log"), `${args.join(" ")}\n`);
const fail = (text) => {
  console.error(text);
  process.exit(1);
};
const all = args.join(" ");
if (state.broken) fail("failed to connect to local Tailscale service");
if (all === "status --json") console.log(JSON.stringify(state.status));
else if (all === "serve status --json")
  console.log(JSON.stringify(state.serve ?? null));
else if (/^serve --bg --https=443 http:\/\/127\.0\.0\.1:\d+$/.test(all)) {
  if (state.refuse) fail("error: serve is not allowed here");
  const host = state.status.Self.DNSName.replace(/\.$/, "");
  state.serve = {
    ...state.serve,
    TCP: { ...state.serve?.TCP, 443: { HTTPS: true } },
    Web: {
      ...state.serve?.Web,
      [`${host}:443`]: {
        Handlers: { "/": { Proxy: args.at(-1) } },
      },
    },
    ...(state.surprise ? { AllowFunnel: { [`${host}:443`]: true } } : {}),
  };
  writeFileSync(file, JSON.stringify(state));
  console.log("Serve started and running in the background.");
} else if (all === "serve --https=443 off") {
  if (!state.serve?.TCP?.[443]) fail("error: handler does not exist");
  if (!state.stuck) state.serve = {};
  writeFileSync(file, JSON.stringify(state));
} else fail(`unknown command: ${all}`);
