export type CaptureSession = { stop: () => void; abort: () => void };
type Options = {
  language: string;
  mode: "device" | "browser";
  stage: (s: string) => void;
  done: (text: string, error?: string) => void;
};
let model: Worker | undefined;
export function dictate({
  language,
  mode,
  stage,
  done,
}: Options): CaptureSession {
  let live = true;
  let timer: number | undefined;
  let release = () => {};
  let stop = () => finish("", "Recording stopped.");
  function finish(text: string, problem?: string) {
    if (!live) return;
    live = false;
    window.clearTimeout(timer);
    release();
    done(
      text.trim(),
      problem ||
        (!text.trim()
          ? "No clear speech detected. Please try again."
          : undefined),
    );
  }
  const abort = () => {
    if (live) {
      live = false;
      window.clearTimeout(timer);
      release();
    }
  };
  function native() {
    const R =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!R) throw Error();
    const rec = new R();
    rec.lang = language;
    rec.interimResults = true;
    rec.continuous = false;
    let last = "";
    rec.onresult = (e: any) => {
      last = Array.from(e.results, (r: any) => r[0].transcript)
        .join(" ")
        .trim();
      if (e.results[e.results.length - 1].isFinal) finish(last);
    };
    rec.onerror = (e: any) =>
      finish(
        "",
        e.error === "not-allowed"
          ? "Allow microphone access to dictate."
          : "Browser recognition failed. Try On device.",
      );
    rec.onend = () => finish(last);
    release = () => {
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.abort();
    };
    stop = () => rec.stop();
    stage("Listening…");
    timer = window.setTimeout(() => finish(last), 22000);
    rec.start();
  }
  function transcribe(samples: Float32Array) {
    stage("Transcribing on device… First use downloads about 66 MB.");
    const worker = (model ??= new Worker("/voice-v1/worker.mjs", {
      type: "module",
    }));
    let complete = false;
    release = () => {
      worker.onmessage = null;
      worker.onerror = null;
      if (!complete) {
        worker.terminate();
        model = undefined;
      }
    };
    const failure = () =>
      finish(
        "",
        "Couldn’t load voice recognition. Try Browser or type instead.",
      );
    worker.onerror = failure;
    worker.onmessage = (e) => {
      if (e.data.error) return failure();
      complete = true;
      finish(e.data.text);
    };
    timer = window.setTimeout(failure, 90000);
    worker.postMessage({ language, samples }, [samples.buffer]);
  }
  async function device() {
    stage("Allow microphone access…");
    const ctx = new AudioContext({ sampleRate: 16000 });
    let stream: MediaStream | undefined;
    let node: AudioWorkletNode | undefined;
    release = () => {
      node?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      void ctx.close();
    };
    await ctx.resume();
    if (!live) return;
    // Prepare capture before opening the device so network latency cannot
    // discard the first syllables while the worklet is downloading.
    stage("Preparing microphone…");
    await ctx.audioWorklet.addModule("/voice-v1/capture.mjs");
    if (!live) return;
    node = new AudioWorkletNode(ctx, "capture");
    stage("Allow microphone access…");
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        noiseSuppression: true,
        echoCancellation: true,
      },
    });
    if (!live) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const chunks: Float32Array[] = [];
    let speech = 0,
      silence = 0,
      closed = false;
    stop = () => {
      if (closed || !live) return;
      closed = true;
      window.clearTimeout(timer);
      if (speech < 3) return finish("");
      release();
      release = () => {};
      const samples = new Float32Array(chunks.length * 1600);
      chunks.forEach((a, i) => samples.set(a, i * 1600));
      try {
        transcribe(samples);
      } catch {
        finish("", "On-device recognition unavailable. Try Browser.");
      }
    };
    node.port.onmessage = (e) => {
      if (!live || closed) return;
      const data = e.data as Float32Array;
      chunks.push(data);
      const energy = Math.sqrt(
        data.reduce((a, b) => a + b * b, 0) / data.length,
      );
      if (energy > 0.008) {
        speech++;
        silence = 0;
      } else silence++;
      if (speech >= 3 && silence >= 15) stop();
    };
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination);
    stage("Listening… Pause or tap the mic to finish.");
    timer = window.setTimeout(() => stop(), 20000);
  }
  void Promise.resolve()
    .then(() => (mode === "device" ? device() : native()))
    .catch((e) =>
      finish(
        "",
        e.name === "NotAllowedError"
          ? "Allow microphone access, then try again."
          : "Microphone unavailable. Try another voice mode or type instead.",
      ),
    );
  return { stop: () => stop(), abort };
}
