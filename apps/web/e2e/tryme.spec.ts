import { expect, test, type Page } from "@playwright/test";
import { count } from "../components/tryme/script";
import { SIDES } from "../components/tryme/sides";

/** Everything that should never happen during a tour. */
function watch(page: Page) {
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(String(e)));
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) bad.push(`called ${r.url()}`); });
  return bad;
}
const spot = (page: Page) => page.locator(".kq-spot"), words = (page: Page) => page.locator("[data-stage]").evaluate((e) => e.textContent ?? "");

for (const [device, viewport] of [["a laptop", { width: 1280, height: 800 }], ["a phone", { width: 360, height: 640 }]] as const)
  for (const s of SIDES) test(`the ${s.id} tour shows every stop on ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport); const bad = watch(page);
    await page.goto(s.href); await page.getByRole("button", { name: s.cta }).click();
    let n = 0;
    for (const screen of s.screens) for (const stop of screen.stops) {
      const note = page.getByRole("dialog", { name: stop.title }); n++;
      await expect(note).toBeVisible(); await expect(note.getByText(`${n} of ${count(s)}`)).toBeVisible();
      await expect(page.locator(`[data-stage="${screen.id}"]`)).toBeVisible();
      await expect(spot(page), stop.title).toBeVisible(); await expect(spot(page)).toHaveText(String(n));
      await expect(async () => { // the target is in view, and settled
        const b = (await spot(page).boundingBox())!; expect(b.width, stop.title).toBeGreaterThan(60); expect(b.height, stop.title).toBeGreaterThan(30); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(viewport.width);
      }).toPass();
      for (const amount of stop.body.match(/₹[\d.]+\d/g) ?? []) await expect(async () => expect(await words(page), stop.title).toContain(amount)).toPass();
      expect(await words(page)).not.toContain("This did not load");
      expect(await page.evaluate(() => document.documentElement.scrollWidth), "no sideways scrolling").toBeLessThanOrEqual(viewport.width);
      await page.getByRole("button", { name: "Next", exact: true }).click();
    }
    await expect(page.getByRole("dialog", { name: s.outro.title })).toBeVisible();
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    expect(bad).toEqual([]);
  });

test("a tour goes back, survives a refresh and answers the arrow keys", async ({ page }) => {
  const bad = watch(page);
  await page.goto("/tryme"); await page.getByRole("link", { name: /Priya Nair.*Order dinner/ }).click();
  await page.getByRole("button", { name: "Order dinner" }).click();
  await expect(page.getByLabel("Your order")).toHaveValue(/Amul Taaza.*bhej do$/);
  await page.keyboard.press("ArrowRight"); await expect(page.getByText("Read as Hinglish")).toBeVisible();
  await page.keyboard.press("ArrowRight"); await expect(page.getByRole("dialog", { name: "One basket, one shop to pay" })).toBeVisible();
  await expect(page.locator("[data-dialog]")).toContainText("Place order, ₹132"); await expect(page).toHaveURL(/step=4/);
  await page.reload();
  await expect(page.locator("[data-dialog]")).toContainText("Place order, ₹132"); // the basket is filled once, not twice
  await page.keyboard.press("ArrowLeft"); await expect(page.getByText("Read as Hinglish")).toBeVisible(); await expect(page.locator("[data-dialog]")).toHaveCount(0);
  await page.keyboard.press("ArrowRight"); await expect(page.locator("[data-dialog]")).toContainText("Place order, ₹132");
  await page.getByRole("button", { name: /Proof/ }).click(); await expect(page.getByRole("dialog", { name: "What the proof says" })).toBeVisible();
  await page.keyboard.press("ArrowRight"); await expect(page.getByText("The signature is valid")).toBeVisible(); // a real check, done in this browser
  await page.getByRole("button", { name: "Switch sides" }).click(); await page.getByRole("menuitemcheckbox").or(page.getByRole("menuitem")).filter({ hasText: "Suresh Kumar" }).click();
  await expect(page).toHaveURL(/\/tryme\/rider$/); await expect(page.getByRole("button", { name: "Start riding" })).toBeVisible();
  expect(bad).toEqual([]);
});

test("the list of tours opens each one at the right place", async ({ page }) => {
  await page.goto("/tryme");
  for (const s of SIDES) await expect(page.getByRole("link", { name: new RegExp(`${s.person}.*${count(s)} stops`) })).toBeVisible();
  await page.getByRole("link", { name: /Pays the neighbour once/ }).first().click();
  await expect(page.getByRole("dialog", { name: "One payment, not three" })).toBeVisible();
});
