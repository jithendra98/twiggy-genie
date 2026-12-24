// Supply only synthesized WAV audio. The browser uses a simulated capture device.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
const base = process.env.BASE_URL || "http://127.0.0.1:3030";
const file = realpathSync(process.argv[2] || ".local/meal-check.wav");
const expected =
  process.argv.slice(3).join(" ") ||
  "Please order a spicy vegetarian meal under 300 rupees";
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .trim()
    .replace(/\s+/g, " ");
const b = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--use-file-for-fake-audio-capture=" + file + "%noloop",
  ],
});
try {
  const p = await b.newPage();
  // Delay only the processor download to expose any missing opening audio.
  // Chrome starts the synthetic stream as soon as the device is opened.
  const delay = Number(process.env.WORKLET_DELAY_MS || 0);
  if (delay > 0)
    await p.route("**/voice-v1/capture.mjs", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      await route.continue();
    });
  const chat = [];
  p.on("request", (r) => {
    if (r.url().endsWith("/api/chat")) chat.push(r.method());
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 160));
  });
  p.on("pageerror", (e) => console.error(e.message));
  await p.goto(base);
  await p.getByText("Try a demo order").click();
  const mic = p.getByTitle("Dictate, then review before sending");
  const field = p.getByLabel("Message Genie");
  await mic.click();
  await p
    .getByRole("status")
    .filter({ hasText: /Listening/ })
    .waitFor({ timeout: 10000 });
  await p.waitForFunction(
    () =>
      document.querySelector('[aria-label="Message Genie"]').value ||
      document.querySelector('[role="alert"]'),
    null,
    { timeout: 110000 },
  );
  const transcript = await field.inputValue();
  console.log(
    "Whisper draft:",
    transcript,
    "Alerts:",
    await p.getByRole("alert").allTextContents(),
  );
  assert.equal(chat.length, 0, "Speech was sent without review");
  assert.equal(normalize(transcript), normalize(expected));
  await p.getByLabel("Send", { exact: true }).click();
  await p
    .getByText("Confirm order", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(chat.length, 1);
  await p.getByText("No thanks", { exact: true }).click();
  await p.getByText(/Nothing was ordered/).waitFor();
  console.log(
    "Synthetic microphone → transcription → explicit Send → preview → decline passed",
  );
} finally {
  await b.close();
}
