import { beforeEach, describe, expect, it } from 'vitest';
import { switchLocalOwner } from './localOwner';

describe('switchLocalOwner', () => {
  beforeEach(() => localStorage.clear());

  it('hides one account\'s local data from the next and restores it later', () => {
    switchLocalOwner(1);
    localStorage.setItem('close_ai_code_sessions', 'mine');
    switchLocalOwner(2);
    expect(localStorage.getItem('close_ai_code_sessions')).toBeNull();
    switchLocalOwner(1);
    expect(localStorage.getItem('close_ai_code_sessions')).toBe('mine');
  });
});
