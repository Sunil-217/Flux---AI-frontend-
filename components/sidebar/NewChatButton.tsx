'use client';

import { useT } from '@/lib/i18n';

interface Props {
  onClick: () => void;
}

export function NewChatButton({ onClick }: Props) {
  const t = useT();
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg border border-[var(--line-strong)] bg-[var(--elevated)] px-3 py-2 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--fill-hover)]"
    >
      <svg className="h-4 w-4 text-[var(--ink-3)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
      </svg>
      {t('New chat')}
    </button>
  );
}
