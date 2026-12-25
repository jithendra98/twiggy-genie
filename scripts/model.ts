import fs from "node:fs";
import { roles } from "../src/intent-roles.ts";
import { createHash } from "node:crypto";
import { encoder, baseName } from "../src/semantic.ts";
const root = "server-build/";
fs.mkdirSync(root, { recursive: true });
// ONNX dynamically resolves its Emscripten loader. Preserve both assets in the function bundle.
for (const ext of ["mjs", "wasm"]) {
  const file = "ort-wasm-simd-threaded." + ext;
  fs.copyFileSync("node_modules/onnxruntime-web/dist/" + file, root + file);
}
async function download(file: string, digest: string) {
  const url =
    "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/" +
    file;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error("Model download HTTP " + response.status);
      const data = Buffer.from(await response.arrayBuffer());
      if (createHash("sha256").update(data).digest("hex") !== digest)
        throw Error("Unexpected model checksum");
      return data;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw Error("Model download failed");
}
for (const [file, digest] of Object.entries({
  "onnx/model_quantized.onnx":
    "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
  "vocab.txt":
    "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
})) {
  const name = file.split("/").at(-1)!;
  const local = [root + name, ".local/" + name].find((x) => fs.existsSync(x));
  const data = local ? fs.readFileSync(local) : await download(file, digest);
  if (createHash("sha256").update(data).digest("hex") !== digest)
    throw Error("Invalid MiniLM asset " + name);
  fs.writeFileSync(root + name, data);
}
const dishes = JSON.parse(
  fs.readFileSync(
    (process.env.DATA_DIR || "data/provisional") + "/dishes.json",
    "utf8",
  ),
) as { name: string }[];
const index: Record<string, number[]> = {};
const encode = await encoder();
for (const name of new Set(dishes.map((d) => baseName(d.name))))
  index[name] = await encode(name);
fs.writeFileSync(root + "index.json", JSON.stringify(index));
console.log("Encoded", Object.keys(index).length, "distinct dishes");
const intentVectors: Record<string, number[][]> = {};
for (const [label, examples] of Object.entries(roles)) {
  intentVectors[label] = [];
  for (const description of examples)
    intentVectors[label].push(await encode(description));
}
fs.writeFileSync(root + "roles.json", JSON.stringify(intentVectors));
console.log("Encoded semantic roles", Object.keys(roles));
