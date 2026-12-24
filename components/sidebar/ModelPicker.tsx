'use client';

import { useEffect, useState } from 'react';
import { listModels, MODEL_KEY, type ModelChoice } from '@/services/api';

/** One choice for Chat, Code and Friday. Hidden until the server offers something to choose between. */
export function ModelPicker() {
  const [models, setModels] = useState<ModelChoice[]>([]);
  const [value, setValue] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem(MODEL_KEY) ?? ''));

  useEffect(() => {
    listModels().then(setModels).catch(() => {});
  }, []);

  if (models.length < 2) return null;

  return (
    <label className="flex items-center gap-2 px-4 pt-1 pb-2 text-xs text-[var(--ink-3)]">
      Model
      <select
        value={models.some((m) => m.id === value) ? value : ''}
        onChange={(e) => {
          setValue(e.target.value);
          localStorage.setItem(MODEL_KEY, e.target.value);
        }}
        className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--elevated)] px-2 py-1.5 text-xs text-[var(--ink)]"
      >
        <option value="">Auto (best)</option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label} · {m.hint}
          </option>
        ))}
      </select>
    </label>
  );
}
