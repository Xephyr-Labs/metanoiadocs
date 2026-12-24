// The page menu asks; the player beside the editor, which can reach the text, answers.
const EVENT = 'mn-listen';

export const requestListen = () => { window.dispatchEvent(new Event(EVENT)); };
export function onListen(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
