import { formatTime } from '../../../src/lib/format-time';

it.each([[0, '0:00'], [5.9, '0:05'], [754, '12:34'], [3599.9, '59:59'], [3600, '1:00:00'], [3723, '1:02:03'], [-1, '0:00']])(
  '%s s', (s, want) => expect(formatTime(s)).toBe(want));
