import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4180",
    launchOptions: { executablePath: process.env.PLAYER_CHROMIUM || undefined },
  },
  webServer: {
    command:
      "python3 -m http.server 4180 --bind 127.0.0.1 --directory dist/watch",
    url: "http://127.0.0.1:4180/",
  },
});
