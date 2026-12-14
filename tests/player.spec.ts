import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
for (const offline of [false, true]) {
  test(
    offline ? "offline edition" : "Hosted player",
    async ({ page, context }) => {
      const problems: string[] = [],
        requests: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) requests.push(r.url());
      });
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const video = page.locator("video");
      if (offline) {
        await context.setOffline(true);
        await page.setContent(
          readFileSync("dist/download/Super-Video-Player.html", "utf8"),
        );
      } else await page.goto("/");
      await expect(video).toHaveJSProperty("currentTime", 6);
      await button("Play video").click();
      await expect
        .poll(() => video.evaluate((v) => (v as HTMLVideoElement).currentTime))
        .toBeGreaterThan(6.05);
      await page.keyboard.press("Space");
      await expect(video).toHaveJSProperty("paused", true);
      await button("Forward 10 seconds").click();
      await expect
        .poll(() => video.evaluate((v) => (v as HTMLVideoElement).currentTime))
        .toBeGreaterThan(16);
      await button("Mute").click();
      await expect(video).toHaveJSProperty("muted", true);
      await button("Unmute").click();
      await button("Playback speed").click();
      await button("1.5×").click();
      await expect(video).toHaveJSProperty("playbackRate", 1.5);
      await button("Fullscreen").click();
      await button("Exit fullscreen").click();
      if (offline) expect(requests).toEqual([]);
      requests.length = 0;
      const buffer = readFileSync("public/valley.mp4");
      const files = page.locator("input[type=file]");
      await files
        .first()
        .setInputFiles(
          ["first.mp4", "second.mp4"].map((name) => ({
            name,
            mimeType: "video/mp4",
            buffer,
          })),
        );
      await expect(video).toHaveJSProperty("paused", false);
      await button("Queue").click();
      await expect(page.locator(".entry")).toHaveCount(2);
      await button("Close").click();
      await files.last().setInputFiles({
        name: "text.srt",
        mimeType: "text/plain",
        buffer: Buffer.from("1\n00:00:00,000 --> 00:00:28,000\nHello"),
      });
      await expect
        .poll(() =>
          video.evaluate(
            (v) => (v as HTMLVideoElement).textTracks[0]?.cues?.length,
          ),
        )
        .toBe(1);
      await video.evaluate((v) => ((v as HTMLVideoElement).currentTime = 29.8));
      await expect(page.locator("header .title")).toHaveText("second.mp4");
      await button("Previous video").click();
      await expect(page.locator("header .title")).toHaveText("first.mp4");
      await files
        .first()
        .setInputFiles({
          name: "bad.avi",
          mimeType: "video/avi",
          buffer: Buffer.from("corrupt"),
        });
      await expect(page.getByText("Couldn’t play this video")).toBeVisible();
      await files.first().setInputFiles("public/valley.mp4");
      await expect(video).toHaveJSProperty("paused", false);
      for (const width of [320, 390, 700, 810, 1280]) {
        await page.setViewportSize({ width, height: 768 });
        expect(
          await page
            .locator(".transport")
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 8),
        ).toBe(true);
      }
      expect(requests).toEqual([]);
      expect(problems).toEqual([]);
    },
  );
}
