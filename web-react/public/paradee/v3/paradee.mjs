// Paradee v3 web TTS runtime: compact lossless US-English phonemizer (PLX2) + pdn v3 WebAssembly engine -> 24 kHz mono audio.
// Works on the main thread, in a Web Worker, or in Node 20+. Zero external dependencies.
//
//   import { loadParadee } from "./paradee.mjs";
//   const tts = await loadParadee({ model: "v3" });                 // "v3" (default) | "v4" | "v2g_v3" | URL | Uint8Array
//   const audio = await tts.synth("Hello there. How are you?");     // Float32Array @ 24000 Hz
//   for await (const chunk of tts.stream(longText)) player.push(chunk);
import { createEngine, relaxedSimdSupported } from "./engine/pdn.mjs";
import { parsePlx2 } from "./frontend/plx2.mjs";
import { loadTokenizer, tokenize } from "./frontend/tokenizer.mjs";
import { setEspeak } from "./frontend/espeak_chain.mjs";
import { useFullLexicon, g2p } from "./frontend/misaki_lite.mjs";

export const SAMPLE_RATE = 24000;
export { relaxedSimdSupported };
const isNode = typeof process !== "undefined" && !!process.versions?.node;
const MAX_IDS = 512;
const EMPTY_LEX = { get: () => undefined, has: () => false, raw: () => undefined };

const loc = (u) => (isNode && u.protocol === "file:" ? decodeURIComponent(u.pathname) : u.href);
async function readBytes(u) {
  if (isNode && u.protocol === "file:") { const fs = await import("node:fs"); return new Uint8Array(fs.readFileSync(decodeURIComponent(u.pathname))); }
  const r = await fetch(u.href); if (!r.ok) throw new Error(`${u.href}: HTTP ${r.status}`); return new Uint8Array(await r.arrayBuffer());
}
async function readText(u) {
  if (isNode && u.protocol === "file:") { const fs = await import("node:fs"); return fs.readFileSync(decodeURIComponent(u.pathname), "utf8"); }
  const r = await fetch(u.href); if (!r.ok) throw new Error(`${u.href}: HTTP ${r.status}`); return r.text();
}

const ABBREV = /(?:^|[\s"“(])(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Rev|Gen|Gov|Sen|Rep|Capt|Lt|Col|Sgt|Adm|Mt|Ft|No|Nos|vs|etc|Inc|Ltd|Co|Corp|Bros|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|[A-Z]|(?:[A-Za-z]\.)+[A-Za-z])\.$/;
export function splitSentences(text) {
  const out = [];
  for (const p of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…]["”’')\]]*)\s+(?=[A-Z"“(\d])/)) {
    if (out.length && ABBREV.test(out[out.length - 1])) out[out.length - 1] += " " + p; else out.push(p);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}
function splitPhonemes(ps, max = MAX_IDS - 12) {
  const out = []; let s = ps;
  while ([...s].length > max) {
    const head = [...s].slice(0, max).join("");
    let k = Math.max(...[", ", "; ", ": ", "— ", "… "].map((p) => head.lastIndexOf(p)));
    k = k > max / 3 ? k + 1 : head.lastIndexOf(" "); if (k <= 0) k = head.length;
    out.push(s.slice(0, k).trim()); s = s.slice(k).trim();
  }
  if (s) out.push(s); return out;
}

export async function loadParadee(opts = {}) {
  const base = new URL(opts.base ?? "./", import.meta.url);
  const {
    model = "v3",
    int8 = 2,
    relaxed = relaxedSimdSupported(),
    warmup = true,
  } = opts;
  const t0 = performance.now();
  if (opts.espeak) setEspeak(opts.espeak);
  else if (opts.espeakUrl) setEspeak(() => import(new URL(opts.espeakUrl, base).href));
  else setEspeak(async () => ({ phonemize: async (t) => t }));

  const pdnSrc = model instanceof Uint8Array || model instanceof ArrayBuffer ? model
    : loc(/^[\w-]+$/.test(model) ? new URL(`models/${model}.pdn`, base) : new URL(model, base));
  const wasmSrc = opts.wasm ?? loc(new URL(`engine/${relaxed ? "pdn_r" : "pdn"}.wasm`, base));
  const lexUrl = opts.lexicon ? new URL(opts.lexicon, base) : new URL("frontend/us.plx2", base);
  const g2pWasmUrl = new URL("frontend/plx2_nn.wasm", base);
  const tokUrl = new URL("frontend/tokenizer.json", base);

  const [engine, lexBytes, g2pWasm] = await Promise.all([
    createEngine(pdnSrc, { int8, relaxed, warmup, wasm: wasmSrc }),
    readBytes(lexUrl),
    readBytes(g2pWasmUrl).catch(() => null),
    readText(tokUrl).then((t) => loadTokenizer(JSON.parse(t))),
  ]);
  const lex = parsePlx2(lexBytes, { wasmBytes: g2pWasm });
  useFullLexicon(lex, EMPTY_LEX);

  async function sentenceIds(sentence) {
    const ps = await g2p(sentence);
    return splitPhonemes(ps).map((p) => ({ phonemes: p, ids: tokenize(p) }));
  }

  return {
    sampleRate: SAMPLE_RATE,
    info: {
      model: typeof model === "string" ? model : "(bytes)",
      engine: "pdn-v3",
      build: engine.relaxed ? "relaxed-simd" : "simd128",
      int8: !!int8,
      frontend: "plx2",
      load_ms: +(performance.now() - t0).toFixed(1),
      memory_bytes: engine.memoryBytes(),
    },
    engine,
    phonemize: g2p,
    splitSentences,
    async plan(text) {
      const out = [];
      for (const s of splitSentences(text)) for (const p of await sentenceIds(s)) out.push({ sentence: s, ...p });
      return out;
    },
    async synth(text, { speed = 1 } = {}) {
      const parts = []; let n = 0;
      for (const s of splitSentences(text)) {
        for (const { ids } of await sentenceIds(s)) {
          const y = engine.synth(ids, speed); parts.push(y); n += y.length;
        }
      }
      const y = new Float32Array(n); let o = 0; for (const p of parts) { y.set(p, o); o += p.length; } return y;
    },
    async *stream(text, { speed = 1, first = 16, chunk = 40, onSentence } = {}) {
      let i = 0;
      for (const s of splitSentences(text)) {
        for (const { phonemes, ids } of await sentenceIds(s)) {
          onSentence?.(i++, s, phonemes);
          for (const c of engine.stream(ids, speed, first, chunk)) yield c;
        }
      }
    },
  };
}
