// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const template = readFileSync(
  path.resolve(__dirname, "../../../supabase/templates/recovery.html"),
  "utf8",
);

describe("password reset email", () => {
  it("has Spanish first, then English, each with its own link", () => {
    const spanish = template.indexOf(
      "{{ .SiteURL }}/reset-password/new?token_hash={{ .TokenHash }}",
    );
    const english = template.indexOf(
      "{{ .SiteURL }}/en/reset-password/new?token_hash={{ .TokenHash }}",
    );
    expect(spanish).toBeGreaterThan(-1);
    expect(english).toBeGreaterThan(spanish);
  });

  it("doesn't use a link that is used up by opening it", () => {
    expect(template).not.toContain("ConfirmationURL");
  });
});
