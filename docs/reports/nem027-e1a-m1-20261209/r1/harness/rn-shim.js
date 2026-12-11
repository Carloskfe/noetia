// Browser stand-in for the React Native components the reader uses. NOT React Native: layout is CSS flexbox, the list
// lays out every row, and gestures are mouse and wheel. It shows the real screen's output and runs its real handlers.
const React = require('react');
const h = React.createElement;
const PX = new Set(['flex', 'opacity', 'zIndex', 'fontWeight', 'elevation', 'shadowOpacity']);
const flat = (s) => (Array.isArray(s) ? Object.assign({}, ...s.map(flat)) : s || {});
function css(style) {
  const o = {};
  for (const [k, v] of Object.entries(flat(style))) {
    const val = typeof v === 'number' && !PX.has(k) ? `${v}px` : v;
    if (k.startsWith('shadow') || k === 'elevation') continue;
    else if (k === 'flex') o.flex = `${v} 1 0%`;
    else if (k.endsWith('Horizontal')) { const b = k.slice(0, -10); o[`${b}Left`] = val; o[`${b}Right`] = val; }
    else if (k.endsWith('Vertical')) { const b = k.slice(0, -8); o[`${b}Top`] = val; o[`${b}Bottom`] = val; }
    else if (k === 'textAlignVertical') continue;
    else o[k] = val;
  }
  return o;
}
const VIEW = { display: 'flex', flexDirection: 'column', position: 'relative', boxSizing: 'border-box', minWidth: 0, minHeight: 0, flexShrink: 0 };
const ROLE = { adjustable: 'slider', header: 'heading', tab: 'tab', tablist: 'tablist', button: 'button', alert: 'alert' };
function aria(p) {
  const s = p.accessibilityState || {};
  return {
    role: ROLE[p.accessibilityRole], 'aria-label': p.accessibilityLabel, 'aria-disabled': s.disabled || undefined,
    'aria-selected': s.selected, 'aria-busy': s.busy || undefined, 'aria-valuetext': p.accessibilityValue && p.accessibilityValue.text,
    'aria-hidden': p.accessibilityElementsHidden || p.importantForAccessibility === 'no-hide-descendants' || undefined,
  };
}
const View = (p) => {
  const ref = React.useRef(null);
  React.useEffect(() => { if (p.onLayout) p.onLayout({ nativeEvent: { layout: { width: ref.current.clientWidth } } }); }, []);
  return h('div', { ref, style: { ...VIEW, ...css(p.style) }, ...aria(p), onClick: p.onStartShouldSetResponder ? (e) => e.stopPropagation() : undefined }, p.children);
};
const Text = (p) => h('div', { ...aria(p), style: { boxSizing: 'border-box', whiteSpace: 'pre-wrap', fontSize: '14px', ...(p.numberOfLines ? { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: p.numberOfLines, overflow: 'hidden' } : {}), ...css(p.style) } }, p.children);
const TouchableOpacity = (p) => {
  const ref = React.useRef(null); const held = React.useRef(null);
  React.useEffect(() => { if (p.onLayout) p.onLayout({ nativeEvent: { layout: { width: ref.current.clientWidth } } }); }, []);
  return h('div', {
    ref, ...aria(p), style: { ...VIEW, cursor: 'pointer', ...css(p.style) },
    onMouseDown: (e) => { if (p.onLongPress) { const t = setTimeout(() => { held.current = 'done'; p.onLongPress(); }, p.delayLongPress); held.current = t; } },
    onMouseUp: () => { if (held.current !== 'done') clearTimeout(held.current); },
    onClick: (e) => { e.stopPropagation(); if (held.current === 'done') { held.current = null; return; } if (!p.disabled && p.onPress) p.onPress({ nativeEvent: { locationX: e.nativeEvent.offsetX } }); },
  }, p.children);
};
const FlatList = React.forwardRef((p, ref) => {
  const box = React.useRef(null);
  const row = (i) => box.current.children[0].children[i];
  React.useImperativeHandle(ref, () => ({
    scrollToIndex: ({ index, viewPosition = 0 }) => { const r = row(index); box.current.scrollTop = r.offsetTop - (box.current.clientHeight - r.clientHeight) * viewPosition; },
    scrollToOffset: ({ offset }) => { box.current.scrollTop = offset; },
  }));
  const seen = () => {
    if (!p.onViewableItemsChanged) return;
    const top = box.current.scrollTop; const bottom = top + box.current.clientHeight;
    const viewableItems = p.data.map((item, index) => ({ item, index })).filter(({ index }) => { const r = row(index); return r.offsetTop + r.clientHeight / 2 >= top && r.offsetTop + r.clientHeight / 2 <= bottom; });
    p.onViewableItemsChanged({ viewableItems });
  };
  return h('div', { ref: box, 'data-list': true, onScroll: seen, onWheel: p.onScrollBeginDrag, style: { flex: '1 1 0%', minHeight: 0, overflowY: 'auto', position: 'relative' } },
    h('div', { style: css(p.contentContainerStyle) }, p.data.map((item, index) => h('div', { key: p.keyExtractor(item, index), 'data-row': index }, p.renderItem({ item, index })))));
});
const Modal = (p) => (p.visible ? h('div', { role: 'dialog', style: { position: 'absolute', inset: 0, display: 'flex', zIndex: 5 } }, p.children) : null);
const ActivityIndicator = () => h('div', { 'data-spinner': true }, '◌');
const TextInput = (p) => h('textarea', { placeholder: p.placeholder, style: css(p.style) });
module.exports = { View, Text, TouchableOpacity, FlatList, Modal, ActivityIndicator, TextInput, SafeAreaView: View, StyleSheet: { create: (s) => s }, Alert: { alert() {} }, Platform: { OS: 'ios' } };
