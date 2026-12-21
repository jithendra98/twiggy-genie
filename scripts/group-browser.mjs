import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
const origin = process.env.BASE_URL || "http://127.0.0.1:3030";
const button = (p, name) => p.getByRole("button", { name, exact: true });
try {
  const host = await browser.newPage();
  const guest = await browser.newPage();
  for (const p of [host, guest]) p.setDefaultTimeout(12000);
  await host.goto(origin);
  await button(host, "Try a demo order").click();
  await button(host, "Group").click();
  await host.getByPlaceholder("Your display name").fill("Host");
  await host.locator("button.dish").first().click();
  await host.getByText("Show invitation QR").click();
  const originUrl = new URL(origin).origin;
  const link = await host.getByLabel("Invitation URL").inputValue();
  assert.equal(new URL(link).origin, originUrl);
  await guest.goto(link);
  await button(guest, "Try a demo order").click();
  await guest.getByPlaceholder("Your display name").fill("Guest");
  await button(guest, "Join order").click();
  await button(guest, "Choose dishes").click();
  await guest.locator(".dish .step button").first().click();
  await guest.getByText(/Guest\s*\(you\)\s*·\s*₹[1-9]/).waitFor();
  await host.getByText(/Guest\s*·\s*₹[1-9]/).waitFor();
  await button(host, "Lock & review").click();
  await host
    .getByRole("button", { name: /Confirm order|Approve amount/ })
    .waitFor();
  await button(host, "No thanks").click();
  await host.getByText(/Nothing was ordered/).waitFor();
  await guest.getByText("Cart locked for host checkout").waitFor();
  console.log(
    "Group invite, separate guest contribution, live refresh, lock, host review and decline passed.",
  );
} finally {
  await browser.close();
}
