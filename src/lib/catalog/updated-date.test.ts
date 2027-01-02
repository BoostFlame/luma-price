import { describe, expect, it } from "vitest";

import { formatUpdated } from "./updated-date";

describe("formatUpdated", () => {
  it("writes the date in Spanish and English", () => {
    const noon = "2026-12-12T16:00:00Z";

    expect(formatUpdated(noon, "es")).toBe("12\u00a0dic\u00a02026");
    expect(formatUpdated(noon, "en")).toBe("Dec 12, 2026");
  });

  it("shows the store's day just after midnight UTC, still the day before in Bolivia", () => {
    const night = "2027-01-01T00:30:00Z";

    expect(formatUpdated(night, "es")).toBe("31\u00a0dic\u00a02026");
    expect(formatUpdated(night, "en")).toBe("Dec 31, 2026");
  });
});
