import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("data/provisional", { recursive: true });
for (const [name, sha] of Object.entries({
  restaurants: "85baac01776af2dd83307a91fe99a3a32decdde6",
  dishes: "a095a7f36f78bd7006da1700f08bcaaadc126a2b",
  intents: "c37278d2b24b344bfc1e8ac99db622870d8018bf",
})) {
  const r = await fetch(
    "https://raw.githubusercontent.com/neeraj0786/twiggy-genie/main/data/" +
      name +
      ".json",
  );
  const b = Buffer.from(await r.arrayBuffer());
  if (
    !r.ok ||
    createHash("sha1")
      .update("blob " + b.length + "\0")
      .update(b)
      .digest("hex") !== sha
  )
    throw Error("Public sample changed: " + name);
  JSON.parse(b.toString());
  await writeFile("data/provisional/" + name + ".json", b);
  console.log("Public sample only:", name, sha);
}
