'use client';

import { SPEEDS } from '@/lib/reader-preferences';
import { useTranslation } from '@/lib/i18n';

interface Props {
  speed: number;
  onChange: (speed: number) => void;
}

export default function SpeedSelector({ speed, onChange }: Props) {
  const ta = useTranslation().t.reader.audio;
  return (
    <div role="group" aria-label={ta.speedGroup} className="flex items-center gap-1 bg-gray-100 rounded-xl p-1">
      {SPEEDS.map((s) => (
        <button
          key={s}
          onClick={() => onChange(s)}
          aria-label={ta.speed(s)}
          aria-pressed={speed === s}
          className={[
            'flex-1 text-xs font-medium py-1.5 rounded-lg transition',
            speed === s ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-800',
          ].join(' ')}
        >
          {s}×
        </button>
      ))}
    </div>
  );
}
