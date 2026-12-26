// Home receives a short search-text prefix. An export or new page can still
// contain Markdown, internal page IDs or a link cut off at the prefix limit.
export function docExcerpt(text: string | null | undefined, title: string): string {
  const plain = (text ?? '')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) =>
      label || (/^[0-9a-f-]{32,36}$/i.test(target) ? 'Linked page' : target))
    .replace(/\[\[[^\]]*$/, '')
    .replace(/!?\[([^\]]+)\]\([^)]*(?:\)|$)/g, '$1')
    .replace(/(?:^|\s)#{1,6}\s+/g, ' · ')
    .replace(/\s+/g, ' ').replace(/^\s*·\s*/, '').trim();
  if (plain === title) return '';
  return title && plain.startsWith(title + ' ') ? plain.slice(title.length).replace(/^\s*·?\s*/, '') : plain;
}
