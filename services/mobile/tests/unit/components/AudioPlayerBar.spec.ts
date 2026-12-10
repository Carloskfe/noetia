import { AudioPlayerBar } from '../../../src/components/AudioPlayerBar';
import { es } from '../../../src/i18n/es';
import { elements, HookHost, textOf } from '../../helpers/hook-host';

const fns = { onPlay: jest.fn(), onPause: jest.fn(), onSkipBack: jest.fn(), onSkipForward: jest.fn(), onSeek: jest.fn(), onSetSpeed: jest.fn(), onClose: jest.fn() };
const render = (over = {}) => {
  const { tree } = new HookHost(AudioPlayerBar as any, {
    isLoaded: true, isLoading: false, isPlaying: false, position: 100, duration: 7300, speed: 1, message: null,
    transport: { kind: 'time', backward: true, forward: true }, ...fns, ...over,
  });
  const by = (label: string) => elements(tree).find((e) => e.props.accessibilityLabel === label)?.props;
  return { tree, by, slider: by(es.reader.progress) };
};
beforeEach(() => Object.values(fns).forEach((f) => f.mockClear()));

it('shows the length of a long book in hours', () => expect(textOf(render().tree)).toContain('2:01:40'));
it('does not show an unknown length as zero', () => {
  const { tree, slider } = render({ duration: 0 });
  expect(textOf(tree)).toContain('--:--');
  slider.onPress({ nativeEvent: { locationX: 1 } });
  slider.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  expect(fns.onSeek).not.toHaveBeenCalled();
});

it('names every control', () => {
  const { tree, by } = render();
  elements(tree).filter((e) => e.type === 'TouchableOpacity').forEach((e) => expect(e.props.accessibilityLabel).toBeTruthy());
  expect(by(es.reader.backSeconds(15))).toBeDefined();
  expect(by(es.reader.play)).toBeDefined();
  expect(render({ isPlaying: true }).by(es.reader.pause)).toBeDefined();
  expect(render({ transport: { kind: 'phrase', backward: false, forward: true } }).by(es.reader.backTwoPhrases).accessibilityState).toEqual({ disabled: true });
});

it('moves with assistive technology, within the book', () => {
  render().slider.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  render({ position: 5 }).slider.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
  render({ position: 7295 }).slider.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  expect(fns.onSeek.mock.calls).toEqual([[115], [0], [7300]]);
});

it('can be closed only when there is text to go back to', () => {
  expect(render().by(es.reader.closePlayer)).toBeDefined();
  expect(render({ onClose: undefined }).by(es.reader.closePlayer)).toBeUndefined();
});
