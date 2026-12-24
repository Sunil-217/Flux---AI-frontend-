import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as api from '@/services/api';
import { AuthScreen } from './AuthScreen';

vi.mock('./AuthProvider', () => ({ useAuth: () => ({ login: vi.fn() }) }));
vi.mock('@/services/api', async (original) => ({
  ...(await original<typeof api>()),
  signin: vi.fn(),
  resendOtp: vi.fn(),
  verifyOtp: vi.fn(),
}));

async function signInUnverified() {
  vi.mocked(api.signin).mockRejectedValue({ response: { data: { detail: 'Please verify your email before signing in.' } } });
  const { container } = render(<AuthScreen />);
  fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'a@example.com' } });
  fireEvent.change(container.querySelector('input[type="password"]')!, { target: { value: 'Test-pass-12345' } });
  fireEvent.submit(container.querySelector('form')!);
  await screen.findByLabelText('Digit 1');
}

describe('AuthScreen', () => {
  beforeEach(() => {
    vi.mocked(api.verifyOtp).mockReset().mockRejectedValue(new Error('stop here'));
    vi.mocked(api.resendOtp).mockReset().mockResolvedValue();
  });

  it('sends an unverified account to the code screen with a new code', async () => {
    await signInUnverified();
    expect(api.resendOtp).toHaveBeenCalledWith('a@example.com');
  });

  it('accepts a whole code autofilled into the first box', async () => {
    await signInUnverified();
    const first = screen.getByLabelText('Digit 1');
    expect(first.getAttribute('maxlength')).toBe('6');
    fireEvent.change(first, { target: { value: '211810' } });
    await waitFor(() => expect(api.verifyOtp).toHaveBeenCalledWith('a@example.com', '211810'));
  });
});
