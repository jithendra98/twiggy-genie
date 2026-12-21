import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
fs.mkdirSync(".local", { recursive: true });
try {
  for (const [width, height] of [
    [1280, 820],
    [390, 844],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(process.env.BASE_URL || "http://127.0.0.1:3030");
    const shot = async (name) =>
      page.screenshot({ path: ".local/" + name + width + ".png" });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await shot("login");
    await button("Try a demo order").click();
    await page
      .getByText("Your preferences", { exact: true })
      .waitFor({ state: "attached" });
    await shot("chat");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page
      .getByLabel("Message Genie")
      .fill("Order spicy vegetarian food under ₹300 within 30 minutes");
    await button("Send").click();
    await button("Confirm order").waitFor();
    await shot("preview");
    await button("Confirm order").click();
    await page.getByText(/Order placed!/).waitFor();
    await button("Orders").click();
    await page.getByText("Cancel order", { exact: true }).waitFor();
    await button("Cancel order").click();
    await page.getByText(/cancelled ·/).waitFor();
    await button("Discover").click();
    await page.getByText("View menu", { exact: true }).first().click();
    await button("Add").first().waitFor();
    await button("Profile").click();
    await button("Save preferences").waitFor();
    assert.deepEqual(errors, []);
    console.log("Browser passed", width, height);
    await page.close();
  }
} finally {
  await browser.close();
}
