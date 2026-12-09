import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "feedback-focus.spec.ts",
  workers: 2,
  use: { baseURL: "http://127.0.0.1:3019", trace: "retain-on-failure" },
  webServer: {
    command: "node tests/browser-harness/server.mjs",
    url: "http://127.0.0.1:3019/tests/browser-harness/feedback-focus.html",
    reuseExistingServer: false,
  },
  projects: [
    { name: "mobile-chrome", width: 375, mobile: true },
    { name: "narrow-desktop-chrome", width: 375, mobile: false },
    { name: "desktop-chrome", width: 1440, mobile: false },
  ].map(({ name, width, mobile }) => ({
    name,
    use: {
      viewport: { width, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    },
  })),
});
