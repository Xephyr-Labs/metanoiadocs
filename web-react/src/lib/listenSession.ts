// One reading of a page: asks the voice worker for a sentence at a time and
// plays them in order, one ahead so there is no gap between them.

export type ListenState = 'loading' | 'playing' | 'paused';
export interface ListenView { state: ListenState; line: number; total: number; speed: number }

interface Line { text: string; last: boolean }
type FromWorker =
  | { type: 'ready'; lines: Line[] }
  | { type: 'audio'; line: number; take: number; rate: number; pcm: Float32Array<ArrayBuffer> }
  | { type: 'failed'; message: string };

export const SPEEDS = [0.8, 1, 1.25, 1.5, 2];
/** Silence after a heading, bullet or paragraph, on top of the voice's own. */
const BLOCK_GAP = 0.3;

/** Safari only. An iPhone on silent mutes Web Audio unless the page says it is
 *  playback; `auto` hands the choice back, for calls and other sounds. */
const audioSession = (type: 'playback' | 'auto') => {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
};

export class ListenSession {
  private worker: Worker;
  private ctx: AudioContext;
  private source: AudioBufferSourceNode | null = null;
  private lines: Line[] = [];
  private ready = new Map<number, AudioBuffer>();
  /** Bumped when the speed changes, so sentences made at the old one are dropped. */
  private take = 0;
  private closed = false;
  private view: ListenView;

  /** Must be made in the click itself: a browser only lets sound start from one. */
  constructor(
    blocks: string[],
    speed: number,
    private on: { change: (v: ListenView) => void; end: () => void; fail: (message: string) => void },
  ) {
    this.view = { state: 'loading', line: 0, total: 0, speed };
    audioSession('playback');
    this.ctx = new AudioContext();
    this.ctx.onstatechange = () => this.sync();
    this.resume();
    this.worker = new Worker('/paradee/listen-worker.mjs', { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.heard(e.data);
    this.worker.onerror = (e) => { e.preventDefault(); this.fail(e.message || 'worker did not start'); };
    this.worker.postMessage({ type: 'open', blocks });
  }

  private set(next: Partial<ListenView>) {
    this.view = { ...this.view, ...next };
    this.on.change(this.view);
  }

  private resume() {
    // Refused while iOS holds the sound (a call, say); Play stays on show.
    this.ctx.resume().catch(() => {});
  }

  /** Shows what the sound is really doing: iOS can hold or stop it by itself. */
  private sync() {
    if (this.closed || this.view.state === 'loading') return;
    const state = this.ctx.state === 'running' ? 'playing' : 'paused';
    if (state !== this.view.state) this.set({ state });
  }

  private fail(message: string) {
    if (this.closed) return;
    this.close();
    this.on.fail(message);
  }

  private heard(m: FromWorker) {
    if (this.closed) return;
    if (m.type === 'failed') return this.fail(m.message);
    if (m.type === 'ready') {
      this.lines = m.lines;
      this.set({ total: m.lines.length });
      this.ask(0);
      this.ask(1);
      return;
    }
    if (m.take !== this.take) return;
    const line = this.lines[m.line];
    const buffer = this.ctx.createBuffer(1, m.pcm.length + (line.last ? Math.round(BLOCK_GAP * m.rate) : 1), m.rate);
    buffer.copyToChannel(m.pcm, 0);
    this.ready.set(m.line, buffer);
    this.play();
  }

  private ask(line: number) {
    if (line < this.lines.length) this.worker.postMessage({ type: 'say', line, take: this.take, speed: this.view.speed });
  }

  /** Starts the current sentence, if it has arrived and nothing is sounding. */
  private play() {
    const { line, state } = this.view;
    const buffer = this.ready.get(line);
    if (this.source || !buffer) return;
    this.ready.delete(line);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);
    source.onended = () => this.next();
    source.start();
    this.source = source;
    if (state === 'loading') this.set({ state: this.ctx.state === 'running' ? 'playing' : 'paused' });
  }

  private next() {
    if (this.closed) return;
    this.source = null;
    const line = this.view.line + 1;
    if (line >= this.lines.length) {
      this.close();
      this.on.end();
      return;
    }
    this.set({ line });
    this.ask(line + 1);
    this.play();
  }

  toggle() {
    if (this.view.state === 'playing') void this.ctx.suspend();
    else if (this.view.state === 'paused') this.resume();
  }

  /** Takes effect from the next sentence. */
  setSpeed(speed: number) {
    this.set({ speed });
    if (!this.lines.length) return;
    this.take += 1;
    this.ready.clear();
    const from = this.source ? this.view.line + 1 : this.view.line;
    this.ask(from);
    if (!this.source) this.ask(from + 1);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.worker.terminate();
    void this.ctx.close();
    audioSession('auto');
  }
}
