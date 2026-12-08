import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "guest-names.spec.ts",
  workers: 2,
  retries: 0,
  use: { baseURL: "http://127.0.0.1:3019", trace: "retain-on-failure" },
  webServer: {
    command: "node tests/browser-harness/server.mjs",
    url: "http://127.0.0.1:3019/tests/browser-harness/guest-names.html",
    reuseExistingServer: false,
    timeout: 60000,
  },
  projects: [320, 768, 1440].map((width) => ({
    name: `width-${width}`,
    use: { viewport: { width, height: 900 }, hasTouch: true },
  })),
});
