import type { Role } from "./intent-roles.ts";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import * as ort from "onnxruntime-web";
const root = "server-build/";
ort.env.wasm.numThreads = 1;
export const baseName = (s: string) => s.split(" (")[0].toLowerCase();
export async function encoder() {
  const tokens = new Map(
    readFileSync(root + "vocab.txt", "utf8")
      .split(/\r?\n/)
      .map((x, i) => [x, i]),
  );
  ort.env.wasm.wasmPaths = {
    mjs: pathToFileURL(root + "ort-wasm-simd-threaded.mjs").href,
    wasm: pathToFileURL(root + "ort-wasm-simd-threaded.wasm").href,
  };
  const session = await ort.InferenceSession.create(
    readFileSync(root + "model_quantized.onnx"),
  );
  // Uncased BERT WordPiece followed by mean pooling and unit normalization.
  function ids(text: string) {
    const out = [tokens.get("[CLS]")!];
    for (const w of text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[a-z0-9]+|[^\s]/g) ?? []) {
      let i = 0;
      const parts: number[] = [];
      while (i < w.length) {
        let j = Math.min(w.length, i + 40);
        while (j > i && !tokens.has((i ? "##" : "") + w.slice(i, j))) j--;
        if (i === j) {
          parts.splice(0, parts.length, tokens.get("[UNK]")!);
          break;
        }
        parts.push(tokens.get((i ? "##" : "") + w.slice(i, j))!);
        i = j;
      }
      out.push(...parts);
      if (out.length >= 63) break;
    }
    return [...out.slice(0, 63), tokens.get("[SEP]")!];
  }
  return async (text: string) => {
    const seq = ids(text);
    const tensor = (v: number[]) =>
      new ort.Tensor("int64", BigInt64Array.from(v, BigInt), [1, v.length]);
    const result = await session.run({
      input_ids: tensor(seq),
      attention_mask: tensor(seq.map(() => 1)),
      token_type_ids: tensor(seq.map(() => 0)),
    });
    const hidden = result.last_hidden_state;
    const vector: number[] = Array(hidden.dims[2]).fill(0);
    const data = hidden.data as Float32Array;
    for (let i = 0; i < data.length; i++) vector[i % vector.length] += data[i];
    const length = Math.hypot(...vector) || 1;
    return vector.map((x) => x / length);
  };
}
let active: ReturnType<typeof encoder> | undefined;
let index: Record<string, number[]>;
export async function embed(text: string) {
  const encode = await (active ??= encoder());
  return encode(text);
}
export function cosine(v: number[], row: number[]) {
  return row.reduce((n, x, i) => n + x * v[i], 0);
}
export async function similarities(text: string) {
  index ??= JSON.parse(readFileSync(root + "index.json", "utf8"));
  const v = await embed(text);
  return new Map(
    Object.entries(index).map(([name, row]) => [name, cosine(v, row)]),
  );
}
let roles: Record<Role, number[][]> | undefined;
export async function classify(text: string) {
  roles ??= JSON.parse(readFileSync(root + "roles.json", "utf8"));
  const vector = await embed(text);
  const ranked = (Object.entries(roles!) as [Role, number[][]][])
    .map(([role, examples]) => ({
      role,
      score: Math.max(...examples.map((row) => cosine(vector, row))),
    }))
    .sort((a, b) => b.score - a.score);
  return { ...ranked[0], margin: ranked[0].score - ranked[1].score };
}
