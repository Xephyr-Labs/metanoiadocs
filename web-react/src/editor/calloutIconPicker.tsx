// BlockSuite 0.27 opens a callout's icon picker (click the emoji, or the smiley
// on the block toolbar) through IconPickerService, which AFFiNE's app provides
// and BlockSuite alone does not: without one both clicks do nothing. This
// serves our own emoji grid in its place.
import { IconPickerServiceIdentifier, IconType, type IconData } from '@blocksuite/affine/shared/services';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { EmojiGrid } from '../components/editor/IconPicker';

type Props = { onSelect?: (data?: IconData) => void };

const iconPickerComponent = (ele: HTMLElement, props: Props) => {
  // Own box per mount: uni-lit mounts on connect and again on its first
  // update, so two roots would otherwise share `ele` while one is unmounting.
  const box = ele.appendChild(document.createElement('div'));
  const root = createRoot(box);
  const render = (p: Props) =>
    root.render(createElement(EmojiGrid, { onPick: (unicode: string) => p.onSelect?.({ type: IconType.Emoji, unicode }) }));
  render(props);
  return { update: render, unmount: () => queueMicrotask(() => { root.unmount(); box.remove(); }) };
};

export const calloutIconPickerExtension = {
  setup: (di: { override: (a: unknown, b: unknown) => void }) =>
    di.override(IconPickerServiceIdentifier, () => ({ iconPickerComponent })),
};
