// Tailwind 3's space-* and divide-* utilities select `> :not([hidden]) ~ :not([hidden])`.
// A sibling combinator with a match-anything left side makes Chrome restyle the whole
// app whenever a node is inserted before #root, as every dialog's focus guard is:
// ~150 ms on a long page with BlockSuite 0.27. Same spacing, no sibling combinator.
// shortcut: a hidden first child now leaves the next one with its gap; drop when on Tailwind 4.
const noSiblingSpace = {
  postcssPlugin: 'no-sibling-space',
  Rule(rule) {
    if (rule.selector.includes(':not([hidden]) ~ :not([hidden])')) {
      rule.selector = rule.selector.replace(/>\s*:not\(\[hidden\]\)\s*~\s*:not\(\[hidden\]\)/g, '> :not([hidden]):not(:first-child)');
    }
  },
};

export default {
  plugins: [
    (await import('tailwindcss')).default(),
    noSiblingSpace,
    (await import('autoprefixer')).default(),
  ],
};
