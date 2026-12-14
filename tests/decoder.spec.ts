import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

// Use "npm run samples" first to exercise the optional media matrix.
test.skip(
  !existsSync("test-media/multi.mkv"),
  "Generate synthetic media with npm run samples",
);
for (const offline of [false, true]) {
  test(
    offline
      ? "local decoder with networking disabled"
      : "local decoder in the web player",
    async ({ page, context }) => {
      test.setTimeout(85000);
      const errors: string[] = [],
        requests: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      if (offline) {
        await context.setOffline(true);
        // WebCodecs needs a secure origin. Fulfill the one document in memory with networking off.
        await page.route("https://player.test/", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: readFileSync("dist/download/Super-Video-Player.html", "utf8"),
          }),
        );
        await page.goto("https://player.test/");
      } else await page.goto("/");
      await expect(page.locator("video")).toHaveJSProperty("currentTime", 6);
      page.on("request", (r) => {
        if (r.url().startsWith("http")) requests.push(r.url());
      });
      const btn = (s: string) =>
        page.getByRole("button", { name: s, exact: true });
      await page.evaluate(() => {
        const canvas = document.querySelector("canvas")!;
        const context = canvas.getContext("2d", { alpha: false })!;
        const paint = context.drawImage.bind(context);
        context.drawImage = ((...args: Parameters<typeof paint>) => {
          canvas.dataset.frames = String(
            Number(canvas.dataset.frames || 0) + 1,
          );
          paint(...args);
        }) as typeof paint;
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (
          ...args: Parameters<typeof start>
        ) {
          const samples = this.buffer?.getChannelData(0);
          if (samples && samples.some((v) => Math.abs(v) > 0.01)) {
            canvas.dataset.audio = "true";
            const crossings = samples.reduce(
              (n, v, i) => (v >= 0 && samples[i - 1] < 0 ? n + 1 : n),
              0,
            );
            canvas.dataset.hz = String(
              Math.round(
                (crossings * this.buffer!.sampleRate) / samples.length,
              ),
            );
          }
          start.apply(this, args);
        };
      });
      const canvas = page.locator("canvas.decoded");
      const files = page.locator("input[type=file]");
      for (const name of [
        "hevc.mp4",
        "eac3.mkv",
        "truehd.mkv",
        "dca.mkv",
        "clip.ts",
        "multi.mkv",
      ]) {
        await test.step(name, async () => {
          await files.first().setInputFiles("test-media/" + name);
          await expect(page.locator("header .title")).toHaveText(name);
          await expect(canvas).toBeVisible();
          await canvas.evaluate((c) => {
            delete (c as HTMLElement).dataset.audio;
            (c as HTMLElement).dataset.frames = "0";
          });
          await expect(canvas).toHaveAttribute("data-audio", "true");
          await expect
            .poll(async () => Number(await canvas.getAttribute("data-frames")))
            .toBeGreaterThan(6);
          await expect(page.locator(".clock")).toContainText("00:10");
          if (name === "hevc.mp4") {
            await btn("Pause").click();
            await btn("Play").click();
            await page.getByLabel("Seek", { exact: true }).evaluate((el) => {
              (el as HTMLInputElement).value = "4";
              el.dispatchEvent(new Event("input", { bubbles: true }));
            });
            await expect(page.locator(".clock")).toContainText("00:04");
            await expect(page.locator(".clock")).toContainText("00:05");
          }
        });
      }
      await expect
        .poll(async () => Number(await canvas.getAttribute("data-hz")))
        .toBeLessThan(590);
      await page.keyboard.press("i");
      await page.getByRole("button", { name: /French/ }).click();
      await expect
        .poll(async () => Number(await canvas.getAttribute("data-hz")))
        .toBeGreaterThan(600);
      await files.last().setInputFiles({
        name: "test.srt",
        mimeType: "text/plain",
        buffer: Buffer.from("1\n00:00:00,000 --> 00:00:09,000\nValley"),
      });
      await expect(page.locator(".caption")).toHaveText("Valley");
      await page.keyboard.press("c");
      await expect(page.locator(".caption")).toBeHidden();
      await btn("Mute").click();
      await btn("Unmute").click();
      await btn("Playback speed").click();
      await btn("1.5×").click();
      await page.keyboard.press("i");
      await page.getByText("Use browser playback").click();
      await expect(canvas).toBeHidden();
      for (const name of ["clip.webm", "sound.flac"]) {
        await files.first().setInputFiles("test-media/" + name);
        await expect(page.locator("header .title")).toHaveText(name);
        await expect(page.locator("video")).toHaveJSProperty("paused", false);
        await expect(page.locator(".clock")).toContainText("00:01");
      }
      await expect(page.locator(".music")).toBeVisible();
      expect(errors).toEqual([]);
      expect(
        requests.filter(
          (url) =>
            !/^http:\/\/127[.]0[.]0[.]1:4180\/(?:cove-192[.]png|decode-worker[.]js|hevc-decode[.](js|wasm))$/.test(
              url,
            ),
        ),
      ).toEqual([]);
    },
  );
}
