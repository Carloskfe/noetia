import sys
src=open(sys.argv[1]).read(); name=sys.argv[2]
muts={
 'M1-nonzero-start-required': ("s >= 0 && s < e", "s > 0 && s < e"),
 'M2-step-one': ("export const NARRATED_STEP = 2;", "export const NARRATED_STEP = 1;"),
 'M3-U1-seek-to-zero': ("? { kind: 'no-seek', rule: 'U-1:no-seek' }", "? { kind: 'target', rule: 'D-1', target: { position: 0, phraseIndex: ids[0], startTime: 0 } }"),
 'M4-PC-resolves-backward': ("base = followingOrdinal(position);\n      if (base < 0) return { kind: 'no-movement', rule: 'P-C:none-available' };", "base = precedingOrdinal(position);\n      if (base < 0) return { kind: 'no-movement', rule: 'P-C:none-available' };"),
 'M5-PB-restarts-current': ("if (edge === base) return { kind: 'no-movement', rule: 'P-B:no-movement' };", ""),
 'M6-exception-ignored': ("timed && ph.exception !== true", "timed"),
 'M7-time-order-not-map-order': ("order.push(i);", "order.push(i); order.sort((a, b) => (starts[a] - starts[b]) || (a - b));"),
}
a,b=muts[name]; assert src.count(a)==1, name
open(sys.argv[1],'w').write(src.replace(a,b))
