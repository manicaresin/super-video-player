import { test, expect, type Page } from "@playwright/test";
import { copyFileSync, mkdirSync } from "node:fs";
function controls(page: Page) {
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  const video = page.locator("video");
  const time = () => video.evaluate((v) => (v as HTMLVideoElement).currentTime);
  return { btn, video, time };
}
test("local library, mini-player, folders, playlists and offline resume", async ({
  page,
  context,
}, info) => {
  const { btn, video, time } = controls(page);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/?library=1");
  await btn("Settings").click();
  await page.getByRole("switch", { name: "Remember position" }).click();
  await page.keyboard.press("Escape");
  await btn("Add item").first().click();
  const folder = info.outputPath("Archive");
  mkdirSync(folder, { recursive: true });
  copyFileSync("public/valley.mp4", folder + "/my-film.mp4");
  await page.getByLabel("Import folder").setInputFiles(folder);
  await page.getByRole("button", { name: /Archive/ }).click();
  await page.getByLabel("Search library").fill("missing");
  await btn("Clear search").click();
  await btn("List view").click();
  await btn("Options for my-film.mp4").click();
  await btn("Add to playlist").click();
  await btn("New playlist").click();
  await page.getByLabel("Playlist name").fill("Road trip");
  await btn("Create playlist").click();
  await btn("Play all").click();
  await expect.poll(time).toBeGreaterThan(0.1);
  await btn("Library").click();
  const start = await time();
  await expect.poll(time).toBeGreaterThan(start + 0.15);
  await btn("Expand player").click();
  await video.evaluate((v) => {
    const el = v as HTMLVideoElement;
    el.pause();
    el.currentTime = 12.5;
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.values(
          JSON.parse(localStorage.getItem("super-player.history") || "{}"),
        ).some((p: any) => p.at === 12.5),
      ),
    )
    .toBe(true);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(btn("Grid view")).toBeVisible();
  await page.getByRole("button", { name: /Road trip/ }).click();
  await btn("Play my-film.mp4").click();
  await expect.poll(time).toBeGreaterThanOrEqual(12.4);
  await btn("Library").click();
  await btn("Options for my-film.mp4").click();
  await btn("Remove from library").click();
  await btn("Remove").click();
  await expect(
    page.getByRole("dialog", { name: "Remove from library" }),
  ).toBeHidden();
  await expect(btn("Play my-film.mp4")).toHaveCount(0);
  await page.reload();
  // The library renders an empty list before IndexedDB finishes loading.
  const saved = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open("super-player.media");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const count = db.transaction("media").objectStore("media").count();
      count.onsuccess = () => resolve(count.result);
      count.onerror = () => reject(count.error);
      db.close();
    };
  }));
  expect(saved).toBe(0);
  await expect(btn("Play my-film.mp4")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("subtitle offset, key conflicts and saved appearance", async ({
  page,
}) => {
  const { btn, video } = controls(page);
  await page.goto("/");
  await expect(video).toHaveJSProperty("currentTime", 6);
  await page.keyboard.press("c");
  const cue = () =>
    video.evaluate(
      (v) => (v as HTMLVideoElement).textTracks[0]?.cues?.[0]?.startTime,
    );
  await expect.poll(cue).toBeDefined();
  const start = (await cue())!;
  await page.keyboard.press("h");
  await expect.poll(cue).toBeCloseTo(start + 0.1);
  await page.keyboard.press("g");
  await page.keyboard.press("g");
  await expect.poll(cue).toBeCloseTo(start - 0.1);
  await btn("Settings").click();
  await btn("Appearance").click();
  await btn("Light").click();
  await btn("Blue").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  await btn("Change Mute").click();
  await page.keyboard.press("q");
  await expect(page.getByText(/Already used/)).toBeVisible();
  await page.keyboard.press("x");
  await page.reload();
  await expect(page.locator("main.light")).toBeVisible();
  await expect(page.locator("main")).toHaveCSS("--accent", "#1855ba");
  await page.keyboard.press("x");
  await expect(video).toHaveJSProperty("muted", true);
});

test("session files stay out of saved history by default", async ({ page }) => {
  const { btn, video } = controls(page);
  await page.goto("/");
  await expect(page).toHaveTitle("Super Video Player");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("public/valley.mp4");
  await expect(video).toHaveJSProperty("paused", false);
  await btn("Library").click();
  await expect(btn("Play valley.mp4")).toBeVisible();
  await page.reload();
  await btn("Library").click();
  await expect(btn("Play valley.mp4")).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem("super-player.history")),
  ).toBeNull();
  await btn("Play Aurora Ridge").click();
  await expect(video).toHaveJSProperty("paused", false);
  await btn("Library").click();
  await btn("Play Sunset Valley").click();
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).toHaveJSProperty("error", null);
});
