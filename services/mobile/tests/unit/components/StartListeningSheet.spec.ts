import { ReadingModeTabs } from '../../../src/components/ReadingModeTabs';
import { StartListeningSheet } from '../../../src/components/StartListeningSheet';
import { en } from '../../../src/i18n/en';
import { es } from '../../../src/i18n/es';
import { elements, HookHost, textOf } from '../../helpers/hook-host';

jest.mock('react-native', () => ({ Modal: 'Modal', Text: 'Text', TouchableOpacity: 'TouchableOpacity', View: 'View', StyleSheet: { create: (s: unknown) => s } }));

const render = (over = {}) => {
  const props = { visible: true, choices: ['heard', 'reading', 'pick', 'beginning'], heardSeconds: 754, readingExcerpt: 'En un lugar', needsReview: false, onChoose: jest.fn(), onCancel: jest.fn(), ...over };
  const { tree } = new HookHost(StartListeningSheet as any, props);
  return { tree, props: props as any, buttons: elements(tree).filter((e) => e.props.accessibilityRole === 'button') };
};

it('lists the choices in order and reports the one pressed', () => {
  const { buttons, props } = render();
  expect(buttons.map(textOf)).toEqual(['Continuar escuchando · 12:34', 'Donde vas leyendoEn un lugar', 'Elegir una frase', 'Desde el principio', 'Cancelar']);
  buttons.slice(0, 4).forEach((b) => b.props.onPress());
  expect(props.onChoose.mock.calls.flat()).toEqual(props.choices);
  buttons[4].props.onPress();
  expect(props.onCancel).toHaveBeenCalledTimes(1);
});

it('warns only about a reading place that is offered', () => {
  expect(textOf(render({ needsReview: true }).tree)).toContain(es.reader.placeNeedsReview);
  expect(textOf(render({ needsReview: true, choices: ['pick', 'beginning'] }).tree)).not.toContain(es.reader.placeNeedsReview);
});

it('the mode selector marks the current mode', () => {
  const { tree } = new HookHost(ReadingModeTabs as any, { mode: 'hybrid', book: { hasText: true, hasAudio: true, hasSync: true }, onSelect: jest.fn() });
  const tabs = elements(tree).filter((e) => e.props.accessibilityRole === 'tab');
  expect(tabs.map((t) => [textOf(t), t.props.accessibilityState.selected])).toEqual([['Lectura', false], ['Escucha Activa', true], ['Solo audio', false]]);
});

it('every reader text exists in both languages, at every level', () => {
  const shape = (o: any): any => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? shape(v) : typeof v]));
  expect(shape(es.reader)).toEqual(shape(en.reader));
  const texts = (o: any): string[] => Object.values(o).flatMap((v: any) => (typeof v === 'object' ? texts(v) : [typeof v === 'function' ? v(1) : v]));
  const a = texts(en.reader); const b = texts(es.reader);
  a.forEach((x, i) => { expect(x).toBeTruthy(); expect(b[i]).not.toBe(x); });
});
