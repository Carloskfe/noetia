/** NEM-027 E-1A-I1-R1: the page turned to is reported, not the one sliding out. */
import React, { act, createRef } from 'react';
import { createRoot, Root } from 'react-dom/client';
import PagedReader from '@/components/PagedReader';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: { reader: { paged: { prev: 'prev', next: 'next', pageOf: () => '' }, audio: {} } } }) }));

const phrases = Array.from({ length: 9 }, (_, index) => ({ index, text: `p${index}`, type: 'text' as const, startTime: index, endTime: index + 1 }));
let root: Root;
let box: HTMLDivElement;
let sliding = 0; // how far the text still is from where it is going
const reported: number[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  reported.length = 0;
  sliding = 0;
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 5000 });
  // Three phrases per page; the text moves as a whole.
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const content = box.querySelector<HTMLElement>('[style*="column"]');
    const pitch = Number(/-([\d.]+)px/.exec(content?.style.transform ?? '')?.[1] ?? 0);
    const moved = 20 - pitch + sliding;
    const i = this.dataset?.phraseIndex;
    const first = Number(/([\d.]+)px/.exec(content?.style.columnWidth ?? '')?.[1] ?? 0) + Number(/([\d.]+)px/.exec(content?.style.columnGap ?? '')?.[1] ?? 0);
    return { left: i === undefined ? (this === content ? moved : 0) : moved + Math.floor(Number(i) / 3) * first } as DOMRect;
  };
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  jest.useRealTimers();
  ['clientWidth', 'scrollWidth', 'getBoundingClientRect'].forEach((k) => { delete (HTMLElement.prototype as any)[k]; });
});
const frame = () => act(async () => { await jest.advanceTimersByTimeAsync(50); });
const turn = async (key: string, still: number) => {
  sliding = still;
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key })); });
  await frame();
  sliding = 0;
};

it('reports the first phrase of the new page while it is still sliding in', async () => {
  const refs = createRef<any>() as React.MutableRefObject<(HTMLElement | null)[]>;
  refs.current = [];
  act(() => root.render(
    <PagedReader phrases={phrases} phraseRefs={refs} fontSizeClass="" dark={false} getSpanClass={() => ''} onPhraseClick={() => {}}
      onPhraseContextMenu={() => {}} initialPhraseIndex={0} onPagePhraseChange={(i) => reported.push(i)} followActive={false} activePhraseIndex={-1} />,
  ));
  await frame();
  await frame();
  expect(reported.at(-1)).toBe(0);
  await turn('ArrowRight', 400);
  expect(reported.at(-1)).toBe(3);
  await turn('ArrowRight', 400);
  expect(reported.at(-1)).toBe(6);
  await turn('ArrowLeft', -400);
  expect(reported.at(-1)).toBe(3);
});

it.each([[400, 0], [1000, 2]])('the page is as wide as the text really has, at %s px', async (width, border) => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  const refs = { current: [] as (HTMLElement | null)[] };
  act(() => root.render(
    <PagedReader phrases={phrases} phraseRefs={refs} fontSizeClass="" dark={false} getSpanClass={() => ''} onPhraseClick={() => {}}
      onPhraseContextMenu={() => {}} onPagePhraseChange={() => {}} followActive={false} activePhraseIndex={-1} />,
  ));
  await frame();
  const content = box.querySelector<HTMLElement>('[style*="column"]')!;
  const card = content.parentElement!;
  const px = (v: string) => parseFloat(v) || 0;

  expect(card.className.split(" ").includes("border")).toBe(border === 2);
  expect(px(content.style.columnWidth)).toBe(px(card.style.width) - px(card.style.paddingLeft) - px(card.style.paddingRight) - border);
});
