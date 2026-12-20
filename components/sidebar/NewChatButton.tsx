'use client';

import { motion } from 'framer-motion';
import { useT } from '@/lib/i18n';

interface Props {
  onClick: () => void;
}

export function NewChatButton({ onClick }: Props) {
  const t = useT();
  return (
    <motion.button
      onClick={onClick}
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.98 }}
      className="group flex w-full items-center gap-2.5 rounded-full border border-[var(--accent)]/30 bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[var(--accent)] to-[var(--accent-strong)] shadow shadow-red-500/30 transition-transform group-hover:rotate-90">
        <svg className="h-3 w-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 4v16m8-8H4" />
        </svg>
      </span>
      {t('New chat')}
    </motion.button>
  );
}
