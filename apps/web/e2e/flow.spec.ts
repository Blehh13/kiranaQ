import { expect, test, type Browser, type Page } from "@playwright/test";

/** Opens the app as one of the demo lane's people, in a browser of their own. */
async function as(browser: Browser, lane: string, key: string) {
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/demo"); // the sign-in is a write with a cookie, so it must come from our own origin
  const r = await page.evaluate(async ([id, k]) => (await fetch(`/api/demo/${id}/persona`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: k, client: "web" }) })).status, [lane, key] as const);
  expect(r).toBe(200);
  return { page, errors, close: () => ctx.close() };
}
const newLane = (page: Page) => page.evaluate(async () => ((await (await fetch("/api/demo", { method: "POST" })).json()) as { sandboxId: string }).sandboxId);

test("a mixed basket goes from a Hinglish sentence to a settled ledger, through the screens", async ({ browser, page }) => {
  await page.goto("/demo");
  const lane = await newLane(page);

  const priya = await as(browser, lane, "priya"), p = priya.page;
  await p.goto("/app/store");
  await p.getByLabel("Your order").fill("do Amul Taaza, ek Maggi 4-pack aur aadha kilo tamatar");
  await p.getByRole("button", { name: "Read my order" }).click();
  await p.getByRole("button", { name: "Add 3 items to the basket" }).click();
  await p.getByLabel("Your shop").selectOption({ label: "Sharma General" });
  await p.getByRole("button", { name: /^Place order/ }).click();
  await expect(p).toHaveURL(/\/app\/orders\/[0-9a-f-]{36}/);
  await expect(p.getByText("from Lakshmi Provisions")).toBeVisible();
  await expect(p.getByText("from Ganesh Fruits")).toBeVisible();
  await expect(p.getByText("from Sharma General")).toBeVisible();
  const orderUrl = new URL(p.url()).pathname;

  // Each supplying shop sees only its own pick list.
  for (const [key, item] of [["sharma", "Maggi"], ["lakshmi", "Amul Taaza"], ["ganesh", "Tomato"]] as const) {
    const s = await as(browser, lane, key);
    await s.page.goto("/app/shop");
    await expect(s.page.getByText(item).first()).toBeVisible();
    if (key === "ganesh") await expect(s.page.getByText("Amul Taaza")).toHaveCount(0);
    await s.page.getByRole("button", { name: "Everything is packed" }).click();
    await expect(s.page.getByText("Packed", { exact: true })).toBeVisible();
    expect(s.errors).toEqual([]); await s.close();
  }

  // Whichever rider was chosen rides the trip in their own browser.
  let rode = false;
  for (const key of ["imran", "suresh"]) {
    const r = await as(browser, lane, key);
    await r.page.goto("/app/rider");
    await expect(r.page.getByRole("button", { name: "Start the trip" }).or(r.page.getByText("Waiting for the next trip"))).toBeVisible();
    if (await r.page.getByRole("button", { name: "Start the trip" }).isVisible()) {
      rode = true;
      await r.page.getByRole("button", { name: "Start the trip" }).click();
      for (let i = 1; i <= 3; i++) { await expect(r.page.getByText(`Stop ${i} of 4`)).toBeVisible(); await r.page.getByRole("button", { name: "I have everything" }).click(); }
      await r.page.getByRole("button", { name: "Deliver and sign" }).click();
      await r.page.getByLabel("Photo of the delivery").setInputFiles("e2e/doorstep.png");
      await expect(r.page.getByAltText("The delivery at the door")).toBeVisible();
      await r.page.getByRole("button", { name: "Sign and deliver" }).click();
      await expect(r.page.getByText("The proof is signed and verified.")).toBeVisible();
      await expect(r.page.getByText("Waiting for the next trip")).toBeVisible();
    }
    expect(r.errors).toEqual([]); await r.close();
  }
  expect(rode).toBe(true);

  // Priya's page was never reloaded: the change arrived live. Her browser then checks the signature itself.
  await expect(p.getByRole("heading", { name: "Delivered" })).toBeVisible();
  await p.getByRole("link", { name: "See the proof" }).click();
  await expect(p.getByRole("heading", { name: "This proof checks out" })).toBeVisible();
  await p.getByRole("button", { name: "Check in my browser" }).click();
  await expect(p.getByText("The signature is valid")).toBeVisible();

  // The public page needs no account and shows nothing personal.
  const publicUrl = (await p.getByRole("link", { name: "Open the check" }).getAttribute("href"))!;
  await page.goto(publicUrl);
  await expect(page.getByRole("heading", { name: "This delivery proof checks out" })).toBeVisible();
  await expect(page.getByText(/Priya|11th Cross/)).toHaveCount(0);

  // Opening a UPI link is not payment.
  await p.goto(orderUrl);
  await p.getByRole("button", { name: /^Pay ₹/ }).click();
  await expect(p.getByRole("dialog").getByRole("img", { name: /UPI code/ })).toBeVisible();
  await p.getByRole("button", { name: "Close" }).click();
  await expect(p.getByText("Not paid")).toBeVisible();
  expect(priya.errors).toEqual([]);

  // Both sides sign, then the lane nets.
  for (const key of ["lakshmi", "ganesh", "sharma"]) {
    const s = await as(browser, lane, key);
    await s.page.goto("/app/ledger");
    await s.page.getByRole("button", { name: /^Sign \d/ }).click();
    await s.page.getByRole("button", { name: "Sign them" }).click();
    await expect(s.page.getByText(/signed on this device/)).toBeVisible();
    if (key === "sharma") {
      await s.page.getByRole("button", { name: "Check the whole chain" }).click();
      await expect(s.page.getByText(/entries check out/)).toBeVisible();
      await s.page.goto("/app/settlements");
      await s.page.getByRole("button", { name: "Net the signed entries now" }).click();
      const pay = s.page.getByRole("button", { name: "Pay by UPI" });
      await expect(pay).toHaveCount(2);
      for (let i = 0; i < 2; i++) { await pay.first().click(); await s.page.getByLabel("UPI reference number").fill(`TEST000${i}`); await s.page.getByRole("button", { name: "I have paid" }).click(); await expect(s.page.getByText("Payer says paid")).toHaveCount(i + 1); }
      await expect(s.page.getByText("Settled", { exact: true })).toHaveCount(0); // not until the payee says so
    }
    expect(s.errors).toEqual([]); await s.close();
  }
  for (const key of ["lakshmi", "ganesh"]) {
    const s = await as(browser, lane, key);
    await s.page.goto("/app/settlements");
    await s.page.getByRole("button", { name: "It arrived" }).click();
    await s.page.getByRole("button", { name: "Yes, it arrived" }).click();
    await expect(s.page.getByText("Settled", { exact: true }).first()).toBeVisible();
    await s.close();
  }
  await priya.close();
});

test("the guided walkthrough runs all fourteen steps and spots the altered proof", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Start the walkthrough" }).click();
  for (let i = 1; i <= 14; i++) { await page.getByRole("button", { name: "Next step" }).click(); await expect(page.getByText(`Step ${i} of 14`)).toBeVisible(); if (i === 11) await expect(page.getByText("Does not verify")).toBeVisible(); }
  await expect(page.getByText("That is the whole loop.")).toBeVisible();
});

test("a new shopkeeper registers, opens a lane, stocks a shelf, sells by text and signs out", async ({ page }) => {
  const email = `owner${Date.now()}@example.test`;
  await page.goto("/app/overview");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Your name").fill("Meena Test");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 10 characters")).toBeVisible();
  await page.getByLabel("Password").fill("a-long-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/(overview|onboarding)/);
  await page.goto("/app/onboarding");
  await page.getByLabel("Shop name").fill("Meena Stores");
  await page.getByLabel("Address").fill("1, Test Street");
  await page.getByLabel("Latitude").fill("12.97"); await page.getByLabel("Latitude").blur();
  await page.getByLabel("Longitude").fill("77.59"); await page.getByLabel("Longitude").blur();
  await page.getByRole("button", { name: "Register my shop" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Lane name").fill("Test lane"); await page.getByLabel("Area").fill("Test area");
  await page.getByRole("button", { name: "Start this lane" }).click();
  await expect(page.getByRole("heading", { name: "Test lane" })).toBeVisible();
  await page.goto("/app/inventory");
  await page.getByRole("button", { name: "Add a product" }).click();
  await page.getByLabel("Search the catalogue").fill("maggi");
  await page.getByRole("button", { name: /Maggi 4-pack/ }).click();
  await page.getByLabel("Price per").fill("56"); await page.getByLabel("In stock now").fill("10");
  await page.getByRole("button", { name: "Add to my stock" }).click();
  await expect(page.getByText("10 packs")).toBeVisible();
  await page.goto("/app/billing");
  await page.getByLabel("What did you sell?").fill("do Maggi 4-pack");
  await page.getByRole("button", { name: "Add to the bill" }).click();
  await expect(page.getByText("₹112").first()).toBeVisible();
  await page.getByRole("button", { name: "Sold. Update my stock" }).click();
  await expect(page.getByText("Sold 1 item for ₹112")).toBeVisible();
  await page.goto("/app/inventory");
  await expect(page.getByText("8 packs")).toBeVisible();
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  await page.getByLabel("Password").fill("a-long-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app\/overview/);
});

test("the theme is remembered and nothing scrolls sideways on a phone", async ({ browser, page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Theme" }).click();
  await page.getByRole("menuitem", { name: "Dark" }).click();
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.goto("/demo"); const lane = await newLane(page);
  const s = await as(browser, lane, "sharma"); await s.page.setViewportSize({ width: 360, height: 780 });
  for (const path of ["/", "/demo", "/app/overview", "/app/orders", "/app/shop", "/app/billing", "/app/inventory", "/app/dispatch", "/app/dispatch/benchmark", "/app/riders", "/app/shops", "/app/lane", "/app/proofs", "/app/ledger", "/app/settlements", "/app/analytics", "/app/munshi", "/app/settings", "/app/store"]) {
    await s.page.goto(path); await s.page.waitForTimeout(500);
    expect(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
  expect(s.errors).toEqual([]); await s.close();
});
