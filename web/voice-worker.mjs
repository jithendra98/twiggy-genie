import { pipeline, env } from "./transformers.min.js";
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL("./", self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = env.localModelPath;
let engine;
self.onmessage = async ({ data }) => {
  try {
    engine ??= pipeline("automatic-speech-recognition", "whisper-tiny", {
      device: "wasm",
      dtype: "q8",
    });
    const transcribe = await engine;
    const result = await transcribe(data.samples, {
      language: data.language === "hi-IN" ? "hindi" : "english",
      task: "transcribe",
      max_new_tokens: 100,
      do_sample: false,
    });
    self.postMessage({ text: result.text.trim() });
  } catch (e) {
    console.error("Speech model unavailable", e.message);
    engine = null;
    self.postMessage({ error: true });
  }
};
