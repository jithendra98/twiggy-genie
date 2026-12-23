import { chromium } from "playwright";
const base = process.env.BASE_URL || "http://127.0.0.1:3030";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
try {
  const p = await browser.newPage();
  let weather = {};
  await p.route("**/api/weather", (r) => r.fulfill({ json: weather }));
  await p.goto(base);
  await p.getByText("Try a demo order").click();
  await p.getByLabel("Message Genie").waitFor();
  for (const [hour, conditions, name] of [
    [8, {}, "Find dosa"],
    [12, {}, "Find biryani"],
    [16, {}, "Find chaat"],
    [21, {}, "Find a quick dinner"],
    [12, { rain: true, temp: 32 }, "Find warm snacks"],
    [12, { temp: 35, rain: false }, "Find a light salad"],
    [12, { temp: 14, rain: false }, "Find hot dal"],
  ]) {
    weather = conditions;
    await p.clock.setFixedTime(
      new Date("2026-12-22T" + String(hour).padStart(2, "0") + ":00:00+05:30"),
    );
    await p.reload();
    await p
      .getByRole("button", { name, exact: true })
      .waitFor({ timeout: 15000 });
    console.log("PASS", hour, conditions, name);
  }
} finally {
  await browser.close();
}
