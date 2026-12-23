/**
 * Some workspace data exists only in this browser. When a different account
 * signs in, the previous account's copy is put aside (not deleted) and this
 * account's own copy, if any, is brought back.
 */
const OWNER_KEY = 'close_ai_owner';

const OWNED_KEYS = [
  'close_ai_code_sessions',
  'close_ai_folders',
  'close_ai_folder_instructions',
  'close_ai_custom_instructions',
  'close_ai_personas',
  'close_ai_active_persona',
  'close_ai_persona_prompt',
  'close_ai_prompts',
  'close_ai_friday_token',
];

export function switchLocalOwner(userId: number): void {
  try {
    const previous = localStorage.getItem(OWNER_KEY);
    const next = String(userId);
    if (previous === next) return;
    if (previous) {
      for (const key of OWNED_KEYS) {
        const current = localStorage.getItem(key);
        if (current !== null) localStorage.setItem(`${key}::${previous}`, current);
        const mine = localStorage.getItem(`${key}::${next}`);
        if (mine !== null) localStorage.setItem(key, mine);
        else localStorage.removeItem(key);
        localStorage.removeItem(`${key}::${next}`);
      }
    }
    localStorage.setItem(OWNER_KEY, next);
  } catch {
    /* storage unavailable — nothing is kept there to leak */
  }
}
