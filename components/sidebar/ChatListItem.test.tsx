import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChatListItem } from './ChatListItem';
import type { ChatSession } from '@/types';

/**
 * On a touch screen the row actions cannot be hovered into view, so a per-row
 * "more" control reveals them. The media query itself is CSS; what is pinned
 * here is the mechanism the CSS keys on — the control exists, is labelled, and
 * flips the row's data-more attribute — and that the pinned marker never
 * depends on it.
 */

const session: ChatSession = { id: 's1', title: 'Quarterly plan', messages: [], createdAt: 1, updatedAt: 1 };
const noop = () => {};

function mount(s: ChatSession = session) {
  return render(
    <ChatListItem
      session={s}
      isActive={false}
      folders={[]}
      onClick={noop}
      onDelete={noop}
      onRename={noop}
      onPin={noop}
      onArchive={noop}
      onAssignFolder={noop}
      onNewFolder={noop}
    />
  );
}

describe('ChatListItem touch actions', () => {
  it('has a labelled "more" control that reveals the row actions on demand', () => {
    mount();
    const more = screen.getByRole('button', { name: 'Chat actions' });
    const wrapper = more.parentElement as HTMLElement;
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(wrapper).toHaveAttribute('data-more', 'false');

    fireEvent.click(more);
    expect(screen.getByRole('button', { name: 'Hide chat actions' })).toHaveAttribute('aria-expanded', 'true');
    expect(wrapper).toHaveAttribute('data-more', 'true');
    // The revealed set carries the class the touch stylesheet keys on.
    expect(wrapper.querySelectorAll('.fx-row-reveal').length).toBeGreaterThan(0);
  });

  it('never hides the pinned marker behind the "more" control', () => {
    mount({ ...session, pinned: true });
    const pin = screen.getByRole('button', { name: 'Unpin chat' });
    expect(pin.classList.contains('fx-row-reveal')).toBe(false);
  });

  it('does not bubble the toggle into selecting the chat', () => {
    const onClick = vi.fn();
    render(
      <ChatListItem session={session} isActive={false} folders={[]} onClick={onClick} onDelete={noop} onRename={noop} onPin={noop} onArchive={noop} onAssignFolder={noop} onNewFolder={noop} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Chat actions' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
