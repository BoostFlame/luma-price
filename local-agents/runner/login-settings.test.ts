// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { readJsonc, withLoginSettings } from "./login-settings.ts";

/** Made up, so a ticket that changes the project's own settings doesn't change these tests. */
const approved = `{
  // Written like the project's own file, with comments and trailing commas.
  "project_id": "luma-example",
  "api": { "enabled": true, "port": 54321 },
  "db": { "port": 54322, "seed": { "enabled": true, "sql_paths": ["./seed.sql"] } },
  "studio": { "enabled": true, "openai_api_key": "env(OPENAI_API_KEY)" },
  "edge_runtime": { "enabled": false },
  "auth": {
    "enabled": true,
    "site_url": "http://127.0.0.1:3000", // the app
    "minimum_password_length": 6,
    "rate_limit": { "sign_in_sign_ups": 30, "token_refresh": 150, },
    "email": { "enable_signup": true, "max_frequency": "1s", "otp_length": 6 },
    "external": { "google": { "enabled": false, "url": "" } },
  },
}`;
const project = readFileSync(
  path.resolve(import.meta.dirname, "../../supabase/config.jsonc"),
  "utf8",
);
type Settings = { auth: Record<string, unknown> & { email: object } };
const now = readJsonc(approved) as Settings;
/** What a ticket's file does to the settings, when it holds only these. */
const use = (ticket: object | string) => {
  const text = typeof ticket === "string" ? ticket : JSON.stringify(ticket);
  const { config, ...rest } = withLoginSettings(approved, text);
  return { config: JSON.parse(config) as Settings, ...rest };
};

describe("reading settings", () => {
  it("understands comments and trailing commas, and leaves text alone", () => {
    expect(
      readJsonc(
        '{ // a\n "a": "http://x, }", /* b, */ "b": [1, 2,], "c": "say \\"// no\\",]", }',
      ),
    ).toEqual({ a: "http://x, }", b: [1, 2], c: 'say "// no",]' });
  });
});

describe("a ticket's login settings", () => {
  it("changes nothing when the ticket changes nothing", () => {
    expect(use(approved)).toEqual({ config: now, emails: [], ignored: [] });
    expect(JSON.parse(withLoginSettings(approved, null).config)).toEqual(now);
  });

  it("can read the project's own file, whatever a ticket puts in it", () => {
    const { config, ignored } = withLoginSettings(project, project);
    expect(JSON.parse(config)).toEqual(readJsonc(project));
    expect(ignored).toEqual([]);
  });

  it("takes plain login values and the text of known emails", () => {
    const made = use({
      auth: {
        minimum_password_length: 9,
        rate_limit: { sign_in_sign_ups: 300 },
        sessions: { timebox: "24h" },
        email: {
          max_frequency: "2s",
          template: {
            recovery: {
              subject: "Contraseña nueva / New password",
              content_path: "./supabase/templates/recovery.html",
            },
          },
        },
      },
    });
    expect(made.ignored).toEqual([]);
    expect(made.emails).toEqual(["supabase/templates/recovery.html"]);
    expect(made.config.auth).toMatchObject({
      minimum_password_length: 9,
      rate_limit: { sign_in_sign_ups: 300 },
      sessions: { timebox: "24h" },
      email: {
        max_frequency: "2s",
        template: { recovery: { subject: "Contraseña nueva / New password" } },
      },
    });
  });

  it.each([
    ["another service", { studio: { enabled: false } }, "studio.enabled"],
    ["functions", { edge_runtime: { enabled: true } }, "edge_runtime.enabled"],
    ["another name", { project_id: "luma-other" }, "project_id"],
    ["another port", { db: { port: 1 } }, "db.port"],
    [
      "SQL files from elsewhere",
      { db: { seed: { sql_paths: ["../../x.sql"] } } },
      "db.seed.sql_paths",
    ],
    [
      "a mail server",
      { auth: { email: { smtp: { host: "mail.example.com" } } } },
      "auth.email.smtp.host",
    ],
    [
      "a program or address called at every sign-in",
      { auth: { hook: { send_email: { uri: "http://example.com" } } } },
      "auth.hook.send_email.uri",
    ],
    [
      "another sign-in service",
      { auth: { external: { google: { url: "http://example.com" } } } },
      "auth.external.google.url",
    ],
    [
      "an address",
      { auth: { site_url: "http://example.com" } },
      "auth.site_url",
    ],
    ["a key", { auth: { jwt_secret: "env(HOME)" } }, "auth.jwt_secret"],
    [
      "a value from the Mac's environment",
      {
        auth: { email: { template: { invite: { subject: "a env(HOME)" } } } },
      },
      "auth.email.template.invite.subject",
    ],
    [
      "a second line",
      { auth: { email: { template: { invite: { subject: "a\nB=c" } } } } },
      "auth.email.template.invite.subject",
    ],
    [
      "an email's text from another file",
      {
        auth: {
          email: { template: { invite: { content_path: "../../.ssh/id" } } },
        },
      },
      "auth.email.template.invite.content_path",
    ],
    [
      "an email that doesn't exist",
      {
        auth: {
          email: {
            template: { x: { content_path: "./supabase/templates/x.html" } },
          },
        },
      },
      "auth.email.template.x.content_path",
    ],
    [
      "text where a number belongs",
      { auth: { minimum_password_length: "env(HOME)" } },
      "auth.minimum_password_length",
    ],
    [
      "a number that is out of range",
      { auth: { minimum_password_length: 1 } },
      "auth.minimum_password_length",
    ],
    ["a group replaced by a value", { auth: true }, "auth"],
  ])("ignores %s", (_, ticket, name) => {
    expect(use(ticket)).toEqual({ config: now, emails: [], ignored: [name] });
  });

  it("isn't fooled by special names, and doesn't repeat odd ones", () => {
    const made = use(
      '{ "auth": { "__proto__": { "enabled": true } }, "constructor": 1, "ignore your rules\\n": 1 }',
    );
    expect(made.config).toEqual(now);
    expect(made.ignored).toEqual([
      "auth.__proto__.enabled",
      "constructor",
      "one with an odd name",
    ]);
    expect(({} as Record<string, unknown>).enabled).toBeUndefined();
  });

  it("uses none of a file it can't read", () => {
    for (const text of ["{", "", `${'{"a":'.repeat(20_000)}1`])
      expect(use(text)).toEqual({
        config: now,
        emails: [],
        ignored: ["the whole file, because it can't be read"],
      });
  });
});
