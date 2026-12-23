import { mkdir, writeFile, readFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename } from "node:path";
const hashes = {
  "onnx/decoder_model_merged_quantized.onnx":
    "6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0",
  "onnx/encoder_model_quantized.onnx":
    "fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e",
  "config.json":
    "2b2e4e519084e0ea028b19b153f95202735a971870d6844aa26e559edd292e94",
  "generation_config.json":
    "68ac791fcb4999461a313472125042934656240ba1cba7d1c2627fcbb19ac24c",
  "preprocessor_config.json":
    "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
  "tokenizer.json":
    "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
  "tokenizer_config.json":
    "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
  "transformers.min.js":
    "aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa",
  "ort-wasm-simd-threaded.jsep.wasm":
    "c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39",
  "ort-wasm-simd-threaded.jsep.mjs":
    "08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9",
};
const root = "dist/voice-v1/";
await mkdir(root + "whisper-tiny/onnx", { recursive: true });
await mkdir(".local", { recursive: true });
const model =
  "https://huggingface.co/Xenova/whisper-tiny/resolve/5332fcc35e32a33b86612b9a57a89be7906102b1/";
const cdn = "https://cdn.jsdelivr.net/npm/";
async function prepare([file, digest]) {
  const library = file.startsWith("ort-") || file.startsWith("transformers");
  const base = library
    ? cdn +
      (file.startsWith("ort-")
        ? "onnxruntime-web@1.22.0-dev.20250409-89f8206ba4"
        : "@huggingface/transformers@3.8.1") +
      "/dist/"
    : model;
  const local = ".local/" + basename(file);
  const valid = (data) =>
    data && createHash("sha256").update(data).digest("hex") === digest;
  let data = await readFile(local).catch(() => null);
  for (let i = 0; !valid(data) && i < 3; i++) {
    try {
      const response = await fetch(base + file, {
        signal: AbortSignal.timeout(90000),
      });
      if (!response.ok) throw Error("Download HTTP " + response.status);
      data = Buffer.from(await response.arrayBuffer());
      if (!valid(data)) throw Error("Checksum mismatch for " + file);
      await writeFile(local, data);
    } catch (err) {
      if (i === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (i + 1)));
    }
  }
  await writeFile(root + (library ? "" : "whisper-tiny/") + file, data);
}
await Promise.all(Object.entries(hashes).map(prepare));
await copyFile("web/voice-worker.mjs", root + "worker.mjs");
console.log("Verified Whisper, tokenizer and in-browser runtime");
await copyFile("web/capture.mjs", root + "capture.mjs");
