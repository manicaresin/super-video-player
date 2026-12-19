import { test, expect } from "@playwright/test";

test("adding a file during the demo keeps queued library items", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/?library=1");
  await button("Options for Aurora Ridge").first().click();
  await button("Add to queue").click();
  await button("Player").click();
  await button("Queue").click();
  await expect(page.locator(".entry")).toHaveCount(2);
  await page.locator("input[type=file]").first().setInputFiles("public/valley.mp4");
  await expect(page.locator(".entry span")).toHaveText([
    "Sunset Valley", "Aurora Ridge", "valley.mp4",
  ]);
  await expect(page.locator(".entry.current span")).toHaveText("Sunset Valley");
});

test("a slow subtitle read cannot replace the latest selection", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("video")).toHaveJSProperty("currentTime", 6);
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      const text = await read.call(this);
      if (this.name === "slow.srt") {
        await new Promise<void>((resolve) => {
          window.addEventListener("finish-read", () => resolve(), { once: true });
          document.body.dataset.readPending = "true";
        });
      }
      return text;
    };
  });
  const input = page.locator('input[accept=".srt,.vtt"]');
  const select = (name: string) => input.setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from("1\n00:00:00,000 --> 00:00:28,000\n" + name),
  });
  await select("slow.srt");
  await expect(page.locator("body")).toHaveAttribute("data-read-pending", "true");
  await select("new.srt");
  await expect(page.locator("video track")).toHaveAttribute("label", "new.srt");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-read")));
  await expect(page.locator("video track")).toHaveAttribute("label", "new.srt");
});
