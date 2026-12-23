import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://127.0.0.1:3030";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
try {
  const p = await browser.newPage({
    permissions: ["geolocation"],
    geolocation: { latitude: 12.9716, longitude: 77.5946 },
  });
  p.setDefaultTimeout(20000);
  const button = (name) => p.getByRole("button", { name, exact: true });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    // Drive only the browser speech interface. The page, parser, database and tools are real.
    window.SpeechRecognition = class {
      abort() {}
      start() {
        window.dictationLang = this.lang;
        this.onresult({
          results: [
            Object.assign(
              [{ transcript: "Mujhe ek veg dosa chahiye 500 ke andar" }],
              { isFinal: true },
            ),
          ],
        });
        setTimeout(() => this.onend?.(), 25);
      }
    };
    window.spoken = [];
    window.speechSynthesis.speak = (utterance) =>
      window.spoken.push({ lang: utterance.lang, text: utterance.text });
  });
  await p.goto(base);
  const weather = p.waitForResponse((r) => r.url().endsWith("/api/weather"));
  await button("Try a demo order").click();
  const w = await (await weather).json();
  if (Number.isFinite(w.temp)) await p.getByText(/Weather by/).waitFor();
  console.log("Weather", Number.isFinite(w.temp) ? w : "time fallback");
  await p
    .getByRole("button", {
      name: /Find (warm snacks|a light salad|hot dal|dosa|biryani|chaat|a quick dinner)/,
    })
    .waitFor();
  await button("Profile").click();
  await p.getByText("Delivery coordinates (optional)").click();
  await button("Use my location").click();
  await p.getByText(/Check the coordinates/).waitFor();
  assert.equal(await p.getByLabel("Latitude").inputValue(), "12.9716");
  await button("Genie").click();
  await p.getByLabel("Recognition mode").selectOption("browser");
  await p.getByLabel("Voice language").selectOption("hi-IN");
  await button("Voice off").click();
  await p.getByTitle("Dictate, then review before sending").click();
  await p.waitForFunction(
    () =>
      document.querySelector('[aria-label="Message Genie"]').value.length > 0,
  );
  assert.match(await p.getByLabel("Message Genie").inputValue(), /Mujhe/);
  assert.equal(await p.evaluate(() => window.dictationLang), "hi-IN");
  assert.equal(await button("Confirm order").count(), 0);
  await button("Send").click();
  await button("Confirm order").waitFor();
  await p
    .getByText(/tool calls/)
    .first()
    .waitFor();
  const spoken = await p.evaluate(() => window.spoken);
  assert.equal(spoken[0].lang, "hi-IN");
  assert.match(spoken[0].text, /dosa/i);
  console.log(
    "Location fixture, suggestion, injected speech input, Hinglish, tool trace, preview and captured speech output passed",
  );
  if (
    process.env.CHECK_LIFECYCLE === "1" &&
    new URL(base).hostname === "127.0.0.1"
  ) {
    await button("Confirm order").click();
    await p.locator(".tracking").waitFor();
    await p
      .locator(".tracking")
      .filter({ hasText: /preparing/i })
      .waitFor();
    await p
      .locator(".tracking")
      .filter({ hasText: /out for delivery/i })
      .waitFor({ timeout: 35000 });
    await p.locator(".tracking").waitFor({ state: "hidden", timeout: 30000 });
    await button("Orders").click();
    await p
      .getByText(/delivered/i)
      .first()
      .waitFor();
    console.log("SSE and simulated delivery passed");
  } else await button("No thanks").click();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
