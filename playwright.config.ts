import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/tests/*.spec.ts",
  timeout: 60000,
  workers: 1,
  expect: { timeout: 12000 },
  use: {
    baseURL: process.env.BUS_URL || "http://127.0.0.1:3000",
    channel: "chrome",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
    viewport: { width: 1440, height: 900 },
    permissions: ["geolocation"],
    geolocation: { latitude: 44.6971, longitude: 10.6426 },
  },
});
