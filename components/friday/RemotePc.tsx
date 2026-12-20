'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, Monitor, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiError, type FridayDevice } from '@/services/api';
import { cn } from '@/lib/utils';

const CARD = 'w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--fill)]/60 p-5 backdrop-blur';

/** Type the code that Friday shows on the PC. */
export function LinkForm({ onLink, onCancel, again }: { onLink: (code: string) => Promise<void>; onCancel?: () => void; again?: string }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = code.replace(/[^a-z0-9]/gi, '').toUpperCase();

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onLink(clean);
    } catch (e) {
      setError(apiError(e, 'Could not link. Check the connection and try again.'));
      setBusy(false);
    }
  };

  return (
    <motion.form
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={CARD}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="text-sm font-medium text-[var(--ink)]">{again ? `Link this device to ${again}` : 'Link your PC'}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-[var(--ink-2)]">
        <li>On your Windows PC, open Friday.</li>
        <li>Press Phone, then “{again ? 'Link another phone' : 'Get a code'}”.</li>
        <li>Type the code here.</li>
      </ol>
      <input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="ABCD 2345"
        aria-label="Code from your PC"
        aria-invalid={!!error}
        maxLength={12}
        autoComplete="one-time-code"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        className="mt-4 h-14 w-full rounded-xl border border-[var(--line)] bg-[var(--base)] text-center text-2xl font-semibold uppercase tracking-[0.2em] text-[var(--ink)] outline-none placeholder:text-[var(--ink-4)] focus:border-[var(--accent)]/60"
      />
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <Button type="submit" className="h-11 flex-1" disabled={clean.length !== 8 || busy}>
          {busy && <Loader2 className="animate-spin" />} Link
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" className="h-11" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </motion.form>
  );
}

/** Choose which Friday to use: this PC (Windows only) or one linked to the account. */
export function PcPicker({
  devices,
  selected,
  canUseHere,
  onSelect,
  onAdd,
  onRemove,
}: {
  devices: FridayDevice[];
  selected: number | 'here' | null;
  canUseHere: boolean;
  onSelect: (id: number | 'here') => void;
  onAdd: () => void;
  onRemove: (id: number) => void;
}) {
  const [confirming, setConfirming] = useState<number | null>(null);
  const pill = (on: boolean) =>
    cn(
      'flex h-10 max-w-[60vw] flex-shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition-colors',
      on ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--ink)]' : 'border-[var(--line)] text-[var(--ink-3)] hover:text-[var(--ink)]'
    );
  const current = devices.find((d) => d.id === selected);

  return (
    <div className="flex w-full flex-wrap items-center justify-center gap-2" role="group" aria-label="Which PC">
      {canUseHere && (
        <button className={pill(selected === 'here')} aria-pressed={selected === 'here'} onClick={() => onSelect('here')}>
          <Monitor className="size-3.5" /> This PC
        </button>
      )}
      {devices.map((d) => (
        <button key={d.id} className={pill(selected === d.id)} aria-pressed={selected === d.id} onClick={() => onSelect(d.id)}>
          <Monitor className="size-3.5 flex-shrink-0" /> <span className="truncate">{d.name}</span>
        </button>
      ))}
      <button className={pill(false)} onClick={onAdd}>
        <Plus className="size-3.5" /> {devices.length ? 'Add' : 'Link a PC'}
      </button>
      {current &&
        (confirming === current.id ? (
          <button className={cn(pill(false), 'border-red-500/40 text-red-300')} onClick={() => onRemove(current.id)} onBlur={() => setConfirming(null)}>
            Remove {current.name}?
          </button>
        ) : (
          <button className={cn(pill(false), 'w-10 justify-center px-0')} aria-label={`Remove ${current.name}`} onClick={() => setConfirming(current.id)}>
            <Trash2 className="size-3.5" />
          </button>
        ))}
    </div>
  );
}
