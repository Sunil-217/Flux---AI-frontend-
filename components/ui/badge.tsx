import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium', {
  variants: {
    tone: {
      neutral: 'bg-[var(--fill)] text-[var(--ink-2)]',
      live: 'bg-emerald-400/12 text-emerald-300',
      warn: 'bg-amber-400/12 text-amber-300',
      error: 'bg-red-400/12 text-red-300',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
