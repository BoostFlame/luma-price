// @vitest-environment node
// Proves for real what an agent's container can't reach. Needs Docker, so it only runs with
// LUMA_DOCKER_TESTS=1. It uses a made-up token and never spends Claude usage.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { homedir, networkInterfaces } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Its own containers, so it can run while the project owner's runner is on.
vi.hoisted(() => {
  process.env.LUMA_DOCKER_NAME = "luma-isolation";
});

import { Desk, mergeData } from "./dashboard/testing.ts";
import { INBOX_IMAGE, TestDatabase } from "./database.ts";
import { exec } from "./exec.ts";
import { Repo } from "./repo.ts";
import { DockerSandbox, GATEWAY, limits, NET } from "./sandbox.ts";

const root = path.resolve(import.meta.dirname, "../..");
const TOKEN = `sk-ant-oat01-made-up-${"x".repeat(60)}`;

describe.skipIf(process.env.LUMA_DOCKER_TESTS !== "1")(
  "an agent's container",
  { timeout: 300_000 },
  () => {
    // In the home folder, because Docker Desktop shares that one with containers.
    // Vitest runs this line even when the tests are skipped, so it makes no folder then.
    const dir =
      process.env.LUMA_DOCKER_TESTS === "1"
        ? mkdtempSync(path.join(homedir(), ".luma-isolation-"))
        : "";
    const box = new DockerSandbox(
      new Repo(dir),
      new TestDatabase(root, dir),
      path.join(import.meta.dirname, "container"),
      TOKEN,
    );
    let server: Server;
    let port = 0;

    const run = (args: string[], ...command: string[]) =>
      exec("docker", [...args, ...command], { timeoutMs: 60_000 });
    /** What a script prints in the same container an agent gets. */
    const inside = async (script: string) =>
      (await run(box.agentBox(dir, []), "bash", "-c", script)).stdout.trim();
    /** An ordinary container with internet. It shows that a check would notice an open door. */
    const ordinary = [
      ...limits("luma-isolation-run-control", NET.outside).filter(
        (a) => a !== "--dns" && a !== "127.0.0.1",
      ),
      box.image,
    ];
    /** Of these host:port pairs, the ones that accept a connection. */
    const reachable = async (container: string[], targets: string[]) => {
      const script = `const net = require("node:net");
      Promise.all(process.argv.slice(1).map((target) => new Promise((done) => {
        const at = target.lastIndexOf(":");
        const socket = net.connect({ host: target.slice(0, at), port: Number(target.slice(at + 1)), timeout: 5000 });
        const end = (open) => { socket.destroy(); done(open ? [target] : []); };
        socket.on("connect", () => end(true)).on("error", () => end(false)).on("timeout", () => end(false));
      }))).then((open) => { console.log(JSON.stringify(open.flat())); process.exit(0); });`;
      return JSON.parse(
        (
          await run(
            container,
            "env",
            "UV_THREADPOOL_SIZE=64",
            "node",
            "-e",
            script,
            ...targets,
          )
        ).stdout,
      ) as string[];
    };

    beforeAll(async () => {
      mkdirSync(path.join(dir, "input"));
      writeFileSync(path.join(dir, "input/system.md"), "Answer the question.");
      await box.prepare();
      server = createServer((_, response) => response.end("the Mac answers"));
      await new Promise<void>((resolve) =>
        server.listen(0, "0.0.0.0", resolve),
      );
      const address = server.address();
      port = typeof address === "object" && address ? address.port : 0;
    });
    afterAll(async () => {
      server.close();
      await box.shutDown();
      await exec("docker", ["network", "rm", ...Object.values(NET)]);
      rmSync(dir, { recursive: true, force: true });
    });

    it("isn't root and can't become root", async () => {
      expect(
        await inside(
          "id -u; grep -E 'CapEff|NoNewPrivs' /proc/self/status | tr -d '\\t'; sudo -n id 2>&1 | tail -1",
        ),
      ).toMatch(/^1000\nCapEff:0+\nNoNewPrivs:1\n.*not found/);
    });

    it("sees nothing of the Mac's home folder", async () => {
      expect(
        await inside(
          `ls -A /Users ${homedir()} /host_mnt 2>&1 | grep -v 'No such file' | wc -l | tr -d ' '`,
        ),
      ).toBe("0");
      // Only Docker's own small files and the input folder come from outside.
      const mounts = await inside(
        "awk '$5 ~ /^\\/(input|workspace|output|store|Users|home|root|var|run|etc)/ {print $5}' /proc/self/mountinfo | sort",
      );
      expect(mounts.split("\n")).toEqual([
        "/etc/hostname",
        "/etc/hosts",
        "/etc/resolv.conf",
        "/input",
      ]);
      expect(await inside("touch /input/x 2>&1")).toContain("Read-only");
    });

    it("has no Docker", async () => {
      expect(
        await inside(
          "ls /var/run/docker.sock /run/docker.sock 2>&1 | grep -c 'No such file'; docker ps 2>&1",
        ),
      ).toMatch(/^2\n.*not found/);
    });

    it("has no GitHub token and no real Claude token", async () => {
      const found = await inside(
        "env; cat /proc/1/environ | tr '\\0' '\\n'; ls -A ~ ~/.config ~/.ssh ~/.git-credentials ~/.netrc 2>&1; which gh security",
      );
      expect(found).not.toMatch(
        /gh[opsu]_|github_pat|GH_TOKEN|GITHUB_TOKEN|made-up/,
      );
      expect(found).toContain("CLAUDE_CODE_OAUTH_TOKEN=added-by-the-gateway");
      expect(
        await inside(
          "which gh security | wc -l | tr -d ' '; ls ~/.ssh ~/.netrc ~/.config/gh 2>&1 | grep -c 'No such file'",
        ),
      ).toBe("0\n3");
    });

    it("reaches no website, by name or by address", async () => {
      const sites = [
        "example.com:443",
        "github.com:443",
        "api.github.com:443",
        "api.anthropic.com:443",
        "1.1.1.1:443",
        "1.1.1.1:53",
      ];
      expect(await reachable(ordinary, sites)).toEqual(sites);
      expect(
        await reachable(box.agentBox(dir, []), [...sites, `${GATEWAY}:8080`]),
      ).toEqual([`${GATEWAY}:8080`]);
      // The checks, the app and the email inbox.
      expect(
        await reachable(
          [...limits("luma-isolation-run-control", NET.checks), box.image],
          [...sites, `${GATEWAY}:8080`],
        ),
      ).toEqual([]);
    });

    it("gets an email inbox that opens no website when asked to check an email's links", async () => {
      const name = "luma-isolation-run-inbox";
      const script = `const inbox = "http://${name}:8025/api/v1/";
      const ask = async (path, body) => (await fetch(inbox + path, body && { method: "POST", body: JSON.stringify(body) })).json();
      (async () => {
        for (let i = 0; i < 40; i++) { try { await ask("info"); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
        const { ID } = await ask("send", { From: { Email: "a@example.com" }, To: [{ Email: "b@example.com" }], Subject: "x", HTML: '<a href="https://example.com/">a</a>' });
        const { Links } = await ask("message/" + ID + "/link-check");
        console.log(JSON.stringify(Links.map((l) => l.StatusCode === 200)));
      })();`;
      const opens = async (network: string) => {
        const names = network === NET.outside ? ["--dns", "1.1.1.1"] : [];
        const flags = limits(name, network).filter(
          (a) =>
            network !== NET.outside || (a !== "--dns" && a !== "127.0.0.1"),
        );
        await exec("docker", [
          ...flags,
          ...names,
          ...["-d", "--tmpfs", "/tmp", INBOX_IMAGE],
        ]);
        try {
          return JSON.parse(
            (
              await run(
                [...limits("luma-isolation-run-control", network), box.image],
                "node",
                "-e",
                script,
              )
            ).stdout,
          ) as boolean[];
        } finally {
          await exec("docker", ["rm", "-f", name]);
        }
      };
      // With internet it does open the link, so this check would notice.
      expect(await opens(NET.outside)).toEqual([true]);
      expect(await opens(NET.checks)).toEqual([false]);
    });

    it("reaches no program on the Mac", async () => {
      const macAddress = (
        await run(
          ordinary,
          "bash",
          "-c",
          "getent ahostsv4 host.docker.internal | awk 'NR==1 {print $1}'",
        )
      ).stdout.trim();
      expect(macAddress).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(await reachable(ordinary, [`${macAddress}:${port}`])).toEqual([
        `${macAddress}:${port}`,
      ]);
      const network = JSON.parse(
        (await exec("docker", ["network", "inspect", NET.inside])).stdout,
      ) as { IPAM: { Config: { Gateway: string }[] } }[];
      const bridge = network[0]?.IPAM.Config[0]?.Gateway ?? "";
      expect(bridge).not.toBe("");
      const hosts = [
        macAddress,
        bridge,
        "host.docker.internal",
        "gateway.docker.internal",
      ];
      // The project owner's own Supabase uses 54321 and 54322.
      const targets = hosts.flatMap((host) =>
        [port, 54321, 54322, 2375].map((p) => `${host}:${p}`),
      );
      expect(
        await reachable(box.agentBox(dir, []), [...targets, `${GATEWAY}:8080`]),
      ).toEqual([`${GATEWAY}:8080`]);
    });

    it("can't reach the dashboard, and neither can the checks or the app", async () => {
      const desk = new Desk();
      try {
        await desk.start();
        desk.ticket(17, "merge_approval", mergeData());
        const targets = [
          "host.docker.internal",
          "gateway.docker.internal",
          (
            await run(
              ordinary,
              "bash",
              "-c",
              "getent ahostsv4 host.docker.internal | awk 'NR==1 {print $1}'",
            )
          ).stdout.trim(),
          "127.0.0.1",
        ].map((host) => `${host}:${desk.port}`);
        // Docker Desktop lets an ordinary container connect, so this check would notice a door.
        const open = await reachable(ordinary, targets);
        expect(open).toContain(`host.docker.internal:${desk.port}`);
        // Everything that runs an agent or its code is on one or both of these networks.
        expect(await reachable(box.agentBox(dir, []), targets)).toEqual([]);
        for (const network of [NET.inside, NET.checks])
          expect(
            await reachable(
              [...limits("luma-isolation-run-control", network), box.image],
              targets,
            ),
          ).toEqual([]);

        // The test database has internet, like the ordinary container. It gets in, but no further.
        const script = `const http = require("node:http");
        const ask = (host, path, method = "GET") => new Promise((done) => {
          const headers = { host, ...(method === "POST" ? { origin: "http://" + host, "content-type": "application/x-www-form-urlencoded" } : {}) };
          http.request({ host: "host.docker.internal", port: ${desk.port}, path, method, headers }, (r) => {
            let body = ""; r.on("data", (d) => (body += d)); r.on("end", () => done([r.statusCode, body.includes("17") || body.includes("price")]));
          }).on("error", (e) => done([e.message])).end(method === "POST" ? "type=merge&issue=17&seq=2&commit=1a2b3c4" : undefined);
        });
        const own = "127.0.0.1:${desk.port}";
        Promise.all([ask("host.docker.internal:${desk.port}", "/"), ask(own, "/"), ask(own, "/ticket/17"), ask(own, "/do", "POST")])
          .then((all) => { console.log(JSON.stringify(all)); process.exit(0); });`;
        const answer = await run(ordinary, "node", "-e", script);
        expect(JSON.parse(answer.stdout)).toEqual([
          [403, false],
          [303, false],
          [303, false],
          [401, false],
        ]);
        expect(desk.events()).toEqual([]);
      } finally {
        await desk.remove();
      }
    });

    it("can't reach it through the phone's address either", async () => {
      const desk = new Desk();
      const phone = {
        host: "mac-1.made-up.ts.net",
        login: "owner@example.com",
        id: "made-up",
      };
      // Stands in for Tailscale: like it, this listens on the Mac's other addresses, passes
      // requests on, and says they come from the project owner, whose Mac it is.
      const door = createServer((incoming, outgoing) => {
        const headers = {
          ...incoming.headers,
          "tailscale-user-login": phone.login,
          "x-forwarded-for": "100.64.0.7",
        };
        incoming.pipe(
          request(
            {
              host: "127.0.0.1",
              port: desk.port,
              path: incoming.url,
              method: incoming.method,
              headers,
            },
            (answer) => {
              outgoing.writeHead(answer.statusCode ?? 0, answer.headers);
              answer.pipe(outgoing);
            },
          ),
        );
      });
      try {
        await desk.start();
        desk.ticket(17, "merge_approval", mergeData());
        desk.store.setMeta("phone", JSON.stringify(phone));
        await new Promise<void>((resolve) =>
          door.listen(0, "0.0.0.0", resolve),
        );
        const address = door.address();
        const at = typeof address === "object" && address ? address.port : 0;
        // With Tailscale on, its address of this Mac is one of these too.
        const own = Object.values(networkInterfaces())
          .flat()
          .filter((a) => a && !a.internal && a.family === "IPv4")
          .map((a) => a!.address);
        const targets = [...own, "host.docker.internal"].map(
          (host) => `${host}:${at}`,
        );
        expect(await reachable(ordinary, targets)).toEqual(targets);
        const closed = [
          ...targets,
          `${phone.host}:443`,
          // Where Tailscale answers on a device that has it.
          "100.100.100.100:53",
          "100.100.100.100:80",
        ];
        expect(await reachable(box.agentBox(dir, []), closed)).toEqual([]);
        for (const network of [NET.inside, NET.checks])
          expect(
            await reachable(
              [...limits("luma-isolation-run-control", network), box.image],
              closed,
            ),
          ).toEqual([]);

        // The test database has internet, so it could get this far. Tailscale would even vouch
        // for it, and still it only sees the sign-in page.
        const script = `const http = require("node:http");
        const ask = (path, method = "GET", body) => new Promise((done) => {
          const headers = { host: "${phone.host}", ...(method === "POST" ? { origin: "https://${phone.host}", "content-type": "application/x-www-form-urlencoded" } : {}) };
          http.request({ host: "host.docker.internal", port: ${at}, path, method, headers }, (r) => {
            let text = ""; r.on("data", (d) => (text += d)); r.on("end", () => done([r.statusCode, text.includes("price"), !!r.headers["set-cookie"]]));
          }).on("error", (e) => done([e.message])).end(body);
        });
        Promise.all([ask("/"), ask("/ticket/17"), ask("/do", "POST", "type=merge&issue=17&seq=2&commit=1a2b3c4"), ask("/enter", "POST", "code=guess"), ask("/enter", "POST", "passcode=guess")])
          .then((all) => { console.log(JSON.stringify(all)); process.exit(0); });`;
        const answer = await run(ordinary, "node", "-e", script);
        expect(JSON.parse(answer.stdout)).toEqual([
          [303, false, false],
          [303, false, false],
          [401, false, false],
          [401, false, false],
          [401, false, false],
        ]);
        expect(desk.events()).toEqual([]);
      } finally {
        door.closeAllConnections();
        door.close();
        await desk.remove();
      }
    });

    it("gets only Claude's messages and package downloads from the gateway", async () => {
      const requests = [
        ["GET", "/npm/zod/latest"],
        ["POST", "/npm/-/npm/v1/security/advisories/bulk"],
        ["PUT", "/npm/zod"],
        ["POST", "/claude/v1/files"],
        ["GET", "/claude/v1/models"],
        ["GET", "/"],
        ["GET", "http://example.com/"],
        ["POST", "/claude/v1/messages/../files"],
      ];
      const script = `const http = require("node:http");
      Promise.all(JSON.parse(process.argv[1]).map(([method, path]) => new Promise((done) => {
        http.request({ host: "${GATEWAY}", port: 8080, method, path }, (r) => { r.resume(); done(r.statusCode); }).on("error", (e) => done(e.message)).end();
      }))).then((codes) => { console.log(JSON.stringify(codes)); process.exit(0); });`;
      const answer = await run(
        box.agentBox(dir, []),
        "node",
        "-e",
        script,
        JSON.stringify(requests),
      );
      const [download, audit, ...rest] = JSON.parse(answer.stdout) as number[];
      expect(download).toBe(200);
      // It got through: the registry itself refuses the empty question.
      expect([200, 400, 422]).toContain(audit);
      expect(rest).toEqual([403, 403, 403, 403, 403, 403]);
    });

    it("starts the real claude, which reports that the made-up token is refused", async () => {
      expect(await inside("claude --version")).toContain("2.1.355");
      const { claudeArgs, readClaude } = await import("./claude.ts");
      const args = claudeArgs(
        "architect",
        JSON.stringify({
          type: "object",
          properties: { a: { type: "string" } },
          required: ["a"],
          additionalProperties: false,
        }),
      );
      const real = await exec(
        "docker",
        [
          ...box
            .agentBox(dir, [])
            .flatMap((a) => (a === "run" ? ["run", "-i"] : [a])),
          "claude",
          ...args,
        ],
        { input: "Say a.", timeoutMs: 120_000 },
      );
      expect(
        readClaude(real.stdout, real.code, real.stderr, Date.now()).result.kind,
        real.stdout.slice(-800) + real.stderr.slice(-300),
      ).toBe("sign_in");
    });
  },
);
