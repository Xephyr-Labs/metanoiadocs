// Turns written text into text the Listen voice can say.
//
// The voice (public/paradee) is English only. It drops characters it has no
// sound for without a word, and says web addresses and clock times as noise,
// so both are dealt with here, before the text reaches it.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Runs of letters and digits from another script (Bangla, Arabic, Chinese…), with the spaces and marks between them. */
const FOREIGN = /(?:(?!\p{Script=Latin})\p{L}|\p{M}|(?![0-9])\p{Nd})(?:(?:(?!\p{Script=Latin})\p{L}|\p{M}|(?![0-9])\p{Nd}|[\s\u200c\u200d।॥,-])*(?:(?!\p{Script=Latin})\p{L}|\p{M}|(?![0-9])\p{Nd}|[।॥]))?/gu;

function clock(whole: string, h: string, m: string, half?: string): string {
  if (+h > 23) return whole;
  const minutes = m === '00' ? (half ? '' : +h > 12 || +h === 0 ? ' hundred' : " o'clock") : m[0] === '0' ? ` oh ${m[1]}` : ` ${m}`;
  return `${+h === 0 ? 'zero' : +h}${minutes}${half ? ` ${half[0].toUpperCase()}M` : ''}`;
}

export interface Speakable {
  /** Empty when nothing in the text can be said. */
  text: string;
  /** Words from another script were left out. */
  foreign: boolean;
}

export function speakable(written: string): Speakable {
  let foreign = false;
  const text = written
    .normalize('NFC')
    .replace(FOREIGN, () => { foreign = true; return ' '; })
    // The voice's word list has no accents; what is left with one is Latin script.
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]'"]/gi, 'web link')
    .replace(/\b([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)\b/g, (_, user: string, host: string) => `${user} at ${host}`.replace(/\./g, ' dot '))
    .replace(/\b(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, (_, y: string, m: string, d: string) => `${MONTHS[+m - 1]} ${+d}, ${y}`)
    .replace(/\b([01]?\d|2\d):([0-5]\d)\b(?!:)(?:\s*([ap])\.?m\b\.?)?/gi, clock)
    .replace(/(\w)\s*–\s*(?=\d)/g, '$1 to ')
    .replace(/\s*(?:→|->|=>)\s*/g, ' to ')
    .replace(/#(?=\d)/g, 'number ')
    .replace(/~(?=\d)/g, 'about ')
    .replace(/_+/g, ' ')
    .replace(/(\p{L})\/(?=\p{L})/gu, '$1 ')
    // APIs is otherwise read as a word.
    .replace(/\b([A-Z]{2,})s\b/g, "$1's")
    // MetanoiaDocs, openPage: said as one unknown word otherwise.
    .replace(/(\p{Ll}{2})(?=\p{Lu}\p{Ll})/gu, '$1 ')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f*`|\\^<>{}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,.;:!?])/g, '')
    .trim();
  if (!/[\p{L}\d]/u.test(text)) return { text: '', foreign };
  // The last word only falls, as speech does at a sentence's end, with a stop after it.
  return { text: /[.!?…]["”’')\]]*$/.test(text) ? text : `${text.replace(/[,;:—–-]+$/, '')}.`, foreign };
}
