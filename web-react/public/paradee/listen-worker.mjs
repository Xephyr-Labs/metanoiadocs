// Runs the Listen voice off the page's own thread, so typing stays smooth.
//   in:  { type: 'open', blocks: string[] }        out: { type: 'ready', lines: { text, last }[] }
//   in:  { type: 'say', line: number, take, speed } out: { type: 'audio', line, take, rate, pcm }
//   out: { type: 'failed', message }
import { loadParadee } from './v3/paradee.mjs';

let voice;
let lines = [];

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'open') {
      voice = await loadParadee({ model: 'v2g_v3' });
      lines = data.blocks.flatMap((b) => voice.splitSentences(b).map((text, i, all) => ({ text, last: i === all.length - 1 })));
      self.postMessage({ type: 'ready', lines });
    } else if (data.type === 'say') {
      const pcm = await voice.synth(lines[data.line].text, { speed: data.speed });
      self.postMessage({ type: 'audio', line: data.line, take: data.take, rate: voice.sampleRate, pcm }, [pcm.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: 'failed', message: String(e?.message ?? e) });
  }
};
