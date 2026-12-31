import { defineConfig, devices } from "@playwright/test";

// Set PLAYWRIGHT_BASE_URL to test an already running app (e.g. a preview
// deploy or the QA agent's build). Otherwise Playwright builds nothing itself:
// it starts the production server from `pnpm build` output on port 3000.
const externalBaseURL = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = externalBaseURL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    // Sandboxes with a preinstalled Chromium can point at it instead of
    // running `playwright install`.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  },
  projects: [
    // Signs one Helper in for the others, and deletes the account afterwards.
    { name: "setup", testMatch: /auth\.setup\.ts/, teardown: "teardown" },
    { name: "teardown", testMatch: /auth\.teardown\.ts/ },
    // Mobile-first: phones are the main target. Tests start signed in; the
    // sign-in specs clear the session.
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], storageState: "e2e/.auth/helper.json" },
      testIgnore: /last-admin\.spec\.ts/,
      dependencies: ["setup"],
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.auth/helper.json",
      },
      testIgnore: /last-admin\.spec\.ts/,
      dependencies: ["setup"],
    },
    // Deactivates the other Admins for a moment, so it runs after the rest.
    {
      name: "last-admin",
      use: {
        ...devices["Pixel 7"],
        storageState: { cookies: [], origins: [] },
      },
      testMatch: /last-admin\.spec\.ts/,
      dependencies: ["mobile", "desktop"],
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : {
        command: "pnpm start",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
