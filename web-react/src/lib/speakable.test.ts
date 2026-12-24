import { describe, expect, it } from 'vitest';
import { speakable } from './speakable';

const say = (s: string) => speakable(s).text;

describe('speakable', () => {
  it('ends every block with a stop, so headings and bullets do not run together', () => {
    expect(say('Next steps')).toBe('Next steps.');
    expect(say('We need:')).toBe('We need.');
    expect(say('Ready?')).toBe('Ready?');
    expect(say('He said "go."')).toBe('He said "go."');
  });

  it('says clock times, which the voice skips when written as digits', () => {
    expect(say('Call at 10:30.')).toBe('Call at 10 30.');
    expect(say('Call at 10:05 pm')).toBe('Call at 10 oh 5 PM.');
    expect(say('Call at 9:00 a.m. today')).toBe('Call at 9 AM today.');
    expect(say('Call at 9:00')).toBe("Call at 9 o'clock.");
    expect(say('14:00–15:30')).toBe('14 hundred to 15 30.');
    expect(say('ratio 99:10')).toBe('ratio 99:10.');
  });

  it('says dates, addresses and joined names', () => {
    expect(say('Due 2026-12-24')).toBe('Due December 24, 2026.');
    expect(say('See https://docs.example.com/p?id=3, then reply.')).toBe('See web link, then reply.');
    expect(say('Mail jo.b@example.com')).toBe('Mail jo dot b at example dot com.');
    expect(say('MetanoiaDocs and create_doc')).toBe('Metanoia Docs and create doc.');
    expect(say('PR #114 and/or iPhone APIs')).toBe('PR number 114 and or iPhone API\'s.');
  });

  it('leaves out other scripts and says so', () => {
    expect(speakable('The team said আমরা কাজ শেষ করেছি, and then left.')).toEqual({ text: 'The team said, and then left.', foreign: true });
    expect(speakable('আমরা কাজ শেষ করেছি। ১২৩')).toEqual({ text: '', foreign: true });
    expect(speakable('Café résumé')).toEqual({ text: 'Cafe resume.', foreign: false });
  });

  it('gives nothing for a line with nothing to say', () => {
    for (const s of ['', '   ', '---', '🎉 👍🏽', '→']) expect(speakable(s).foreign, s).toBe(false);
    for (const s of ['', '   ', '---', '🎉 👍🏽']) expect(say(s), s).toBe('');
    expect(say('Done 🎉')).toBe('Done.');
  });
});
