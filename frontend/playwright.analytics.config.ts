import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "analytics-redesign.spec.ts",
  workers: 2,
  retries: 0,
  use: { baseURL: "http://127.0.0.1:3019", trace: "retain-on-failure" },
  webServer: {
    command: "node tests/browser-harness/server.mjs",
    url: "http://127.0.0.1:3019/tests/browser-harness/index.html",
    reuseExistingServer: false,
    timeout: 60000,
  },
  projects: [320, 360, 375, 390, 430, 768, 1024, 1440].map((width) => ({
    name: `width-${width}`,
    use: { viewport: { width, height: 900 } },
  })),
});
