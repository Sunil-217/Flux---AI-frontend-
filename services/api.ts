import axios, { AxiosError } from 'axios';
import type { Source, ChatSession, User } from '@/types';
import { featureEnabledCached } from '@/lib/features';
import type { WidgetConfig } from '@/lib/widgetTheme';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:8000';
const TOKEN_KEY = 'close_ai_token';

const client = axios.create({ baseURL: API_BASE, timeout: 120000 });

// ── Token helpers ──
export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}
export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

// Attach the JWT to every request when present.
client.interceptors.request.use((cfg) => {
  const t = getToken();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  // Not for /v1/: the widget's CORS rules do not allow this header.
  if (!cfg.url?.startsWith('/v1/')) Object.assign(cfg.headers, modelHeader());
  return cfg;
});

export const MODEL_KEY = 'close_ai_model';

/** The user's model pick, sent with every request. Empty means the server decides. */
function modelHeader(): Record<string, string> {
  const id = typeof window === 'undefined' ? '' : localStorage.getItem(MODEL_KEY);
  return id ? { 'X-Model': id } : {};
}

export interface ModelChoice {
  id: string;
  label: string;
  hint: string;
}

export async function listModels(): Promise<ModelChoice[]> {
  const res = await client.get<{ models: ModelChoice[] }>('/models');
  return res.data.models ?? [];
}

export const UNAUTHORIZED_EVENT = 'close_ai:unauthorized';

/** The server rejected the token this request carried: the session is over. */
function endSession(sentToken: string) {
  if (typeof window === 'undefined' || getToken() !== sentToken) return;
  clearToken();
  window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
}

client.interceptors.response.use(undefined, (error: AxiosError) => {
  const sent = String(error.config?.headers?.Authorization ?? '').replace('Bearer ', '');
  const url = error.config?.url ?? '';
  // /auth/* answers 401 for a wrong password, /v1/* for a bad API key.
  if (error.response?.status === 401 && sent && !url.startsWith('/v1/') && (!url.startsWith('/auth/') || url === '/auth/me')) {
    endSession(sent);
  }
  return Promise.reject(error);
});

/** Pull the human-readable message out of a FastAPI error response. */
export function apiError(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const err = e as AxiosError<{ detail?: string | { msg?: string; loc?: (string | number)[] }[] }>;
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  // FastAPI's validation errors are a list, e.g. an email address it will not accept.
  if (Array.isArray(detail) && detail[0]?.msg) return `${detail[0].loc?.at(-1) ?? 'Input'}: ${detail[0].msg}`;
  if (err?.request && !err.response) return 'Could not reach the server. Please wait a few seconds and try again.';
  return fallback;
}

// ── Auth ──
export interface AuthResult {
  access_token: string;
  token_type: string;
  user: User;
}

/** Signup result. For a designated admin email the server skips OTP and returns
 *  a token (auto_login) so we log in immediately; everyone else gets the OTP flow. */
export interface SignupResult {
  auto_login?: boolean;
  access_token?: string;
  token_type?: string;
  user?: User;
  message?: string;
  email?: string;
}

export async function signup(body: {
  name: string;
  email: string;
  password: string;
  phone: string;
}): Promise<SignupResult> {
  const res = await client.post<SignupResult>('/auth/signup', body);
  return res.data;
}

export async function verifyOtp(email: string, code: string): Promise<AuthResult> {
  const res = await client.post<AuthResult>('/auth/verify-otp', { email, code });
  return res.data;
}

export async function resendOtp(email: string): Promise<void> {
  await client.post('/auth/resend-otp', { email });
}

export async function signin(email: string, password: string): Promise<AuthResult> {
  const res = await client.post<AuthResult>('/auth/signin', { email, password });
  return res.data;
}

export async function forgotPassword(email: string): Promise<void> {
  await client.post('/auth/forgot-password', { email });
}

export async function resetPassword(
  email: string,
  code: string,
  newPassword: string
): Promise<AuthResult> {
  const res = await client.post<AuthResult>('/auth/reset-password', {
    email,
    code,
    new_password: newPassword,
  });
  return res.data;
}

export async function getMe(): Promise<User> {
  const res = await client.get<User>('/auth/me');
  return res.data;
}

export async function updateProfile(
  name: string,
  phone?: string,
  avatar?: string | null,
): Promise<User> {
  const res = await client.post<User>('/auth/profile', { name, phone, avatar });
  return res.data;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await client.post<{ access_token?: string }>('/auth/change-password', {
    current_password: currentPassword,
    new_password: newPassword,
  });
  // Changing the password ends every older session; keep this one.
  if (res.data.access_token) setToken(res.data.access_token);
}

// ── Chats (server-side per-user memory) ──
export async function getChats(): Promise<ChatSession[]> {
  const res = await client.get<{ data: ChatSession[] }>('/chats');
  return res.data.data ?? [];
}

/** Send only what this tab changed; chats it didn't touch stay as they are. */
export async function patchChats(upsert: ChatSession[], remove: string[]): Promise<void> {
  await client.patch('/chats', { upsert, delete: remove });
}

/** Ask the backend for a short, smart title based on the first message. */
export async function generateTitle(question: string): Promise<string> {
  try {
    const res = await client.post<{ title: string }>('/title', { question });
    return res.data.title ?? '';
  } catch {
    return '';
  }
}

/** Suggest follow-up questions based on the last exchange. */
export async function getFollowups(question: string, answer: string): Promise<string[]> {
  try {
    const res = await client.post<{ questions: string[] }>('/followups', { question, answer });
    return res.data.questions ?? [];
  } catch {
    return [];
  }
}

/** Translate text into a target language. */
export async function translateText(text: string, language: string): Promise<string> {
  const res = await client.post<{ text: string }>('/translate', { text, language });
  return res.data.text ?? '';
}

/** Summarise a conversation into a concise markdown summary. */
export async function summarizeConversation(
  history: { role: string; content: string }[]
): Promise<string> {
  const res = await client.post<{ summary: string }>('/summary', { history });
  return res.data.summary ?? '';
}

// ── Read-only share links ──
export interface SharedChat {
  title: string;
  messages: { role: string; content: string; image?: string }[];
  created_at: string;
}

/** Create a public read-only snapshot of a chat; returns its share id. */
export async function createShare(
  title: string,
  messages: { role: string; content: string; image?: string }[]
): Promise<string> {
  const res = await client.post<{ id: string }>('/share', { title, messages });
  return res.data.id;
}

/** Fetch a shared chat snapshot (public — no auth needed). */
export async function getSharedChat(id: string): Promise<SharedChat> {
  const res = await client.get<SharedChat>(`/share/${id}`);
  return res.data;
}

/** Ask the model to edit a code file; returns the full updated contents. */
/** A Code-mode conversation turn, sent to the agent so follow-ups keep context. */
export interface CodeTurn {
  role: 'user' | 'assistant';
  content: string;
}

export async function editCodeFile(
  filename: string,
  content: string,
  instruction: string,
  history: CodeTurn[] = []
): Promise<string> {
  const res = await client.post<{ content: string }>(
    '/edit-file',
    { filename, content, instruction, history },
    // The powerful 480B coder is slower than chat, and the backend may fall back
    // to a second model — give the whole chain generous room before giving up.
    { timeout: 300_000 }
  );
  return res.data.content ?? '';
}

interface PlanStep {
  path: string;
  action: 'edit' | 'create';
  reason: string;
}

export interface CodePlan {
  mode: 'edit' | 'answer';
  files: PlanStep[];
  notes: string;
}

/** Ask the agent which files to touch (and whether this is a question or an edit). */
export async function agentPlan(
  tree: string[],
  instruction: string,
  history: CodeTurn[] = []
): Promise<CodePlan> {
  const res = await client.post<CodePlan>('/agent-plan', { tree, instruction, history });
  return res.data;
}

export interface CodeContextFile {
  path: string;
  content: string;
}

/** Answer a question about the user's code, given the contents of relevant files. */
export async function answerCodeQuestion(
  question: string,
  files: CodeContextFile[],
  history: CodeTurn[] = []
): Promise<string> {
  const res = await client.post<{ answer: string }>(
    '/code-answer',
    { question, files, history },
    { timeout: 180_000 }
  );
  return res.data.answer;
}

// ── Developer API keys (platform feature: call Close AI like OpenAI) ──
export interface ApiKeyInfo {
  id: number;
  name: string;
  prefix: string;
  revoked: boolean;
  usage_count: number;
  total_tokens: number;
  plan?: string;
  created_at?: string;
  last_used_at?: string;
}

/** Create a key. The raw `key` is returned ONCE — show it and never again. */
export async function createApiKey(name: string): Promise<{ key: string; info: ApiKeyInfo }> {
  const res = await client.post<{ key: string; info: ApiKeyInfo }>('/api-keys', { name });
  return res.data;
}

export async function listApiKeys(): Promise<ApiKeyInfo[]> {
  const res = await client.get<{ keys: ApiKeyInfo[] }>('/api-keys');
  return res.data.keys ?? [];
}

export async function revokeApiKey(id: number): Promise<void> {
  await client.delete(`/api-keys/${id}`);
}

// ── Deep research, quiz, memory, media sources, neural TTS ──
export interface ResearchSource {
  title: string;
  url: string;
}

/** Multi-step web research with a cited markdown report. Slow (30–90s). */
export async function deepResearch(
  question: string
): Promise<{ report: string; sources: ResearchSource[] }> {
  const res = await client.post<{ report: string; sources: ResearchSource[] }>(
    '/research',
    { question },
    { timeout: 300_000 }
  );
  return res.data;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  answer: number; // index into options
  explanation: string;
}

/** Generate a quiz from the chat's uploaded docs (chat_id) or raw content. */
export async function generateQuiz(body: {
  chat_id?: string;
  content?: string;
  count?: number;
}): Promise<QuizQuestion[]> {
  const res = await client.post<{ questions: QuizQuestion[] }>('/quiz', body, {
    timeout: 120_000,
  });
  return res.data.questions ?? [];
}

/** Index a YouTube video's transcript into this chat (then ask questions about it). */
export async function uploadYoutube(url: string, chatId: string): Promise<string> {
  const res = await client.post<{ source: string }>(
    '/upload-youtube',
    { url, chat_id: chatId },
    { timeout: 120_000 }
  );
  return res.data.source ?? url;
}

/** Transcribe an uploaded video/audio file (Groq Whisper) and index it for Q&A. */
export async function uploadVideo(file: File, chatId: string): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('chat_id', chatId);
  const res = await client.post<{ source?: string }>('/upload-video', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 180_000, // transcription of longer clips can take a while
  });
  return res.data.source || file.name;
}

/** Index a public GitHub repo's code into this chat. */
export async function uploadGithub(url: string, chatId: string): Promise<string> {
  const res = await client.post<{ source: string }>(
    '/upload-github',
    { url, chat_id: chatId },
    { timeout: 180_000 }
  );
  return res.data.source ?? url;
}

/** Neural TTS (edge-tts) — returns MP3 bytes for an answer. */
export async function ttsSpeak(text: string, voice?: string): Promise<Blob> {
  const res = await client.post(
    '/tts',
    { text: text.slice(0, 2000), ...(voice ? { voice } : {}) },
    { responseType: 'blob', timeout: 60_000 }
  );
  return res.data as Blob;
}

/** Fire-and-forget: extract durable user facts from an exchange into memory. */
export async function extractMemory(question: string, answer: string): Promise<void> {
  try {
    await client.post('/memory/extract', { question, answer });
  } catch {
    /* memory is best-effort */
  }
}

export async function getMemoryFacts(): Promise<string[]> {
  const res = await client.get<{ facts: string[] }>('/memory');
  return res.data.facts ?? [];
}

export async function clearMemory(): Promise<void> {
  await client.delete('/memory');
}

export async function deleteMemoryFact(index: number): Promise<string[]> {
  const res = await client.delete<{ facts: string[] }>(`/memory/${index}`);
  return res.data.facts ?? [];
}

// ── Chat with a URL (fetch + index a web page) ──
export async function uploadUrl(url: string, chatId: string): Promise<string> {
  const res = await client.post<{ source: string }>('/upload-url', { url, chat_id: chatId });
  return res.data.source ?? url;
}

// ── PDF upload ──
/** What the server did with the document. Reported by /upload — never guessed:
 *  "reused" means the identical file was already indexed and no embedding
 *  quota was spent. */
export type IndexingOutcome = 'indexed' | 'replaced' | 'reused';

export interface UploadResult {
  filename: string;
  /** Chunks the server actually stored. Absent on older backends. */
  chunks?: number;
  outcome?: IndexingOutcome;
}

export async function uploadFile(file: File, chatId: string): Promise<UploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('chat_id', chatId);
  const res = await client.post<{
    filename?: string;
    total_chunks?: number;
    indexing?: IndexingOutcome;
  }>('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  // Both extras are optional on purpose: a backend that predates them simply
  // reports nothing, and the UI shows nothing rather than inventing a number.
  return {
    filename: res.data.filename || file.name,
    chunks: res.data.total_chunks,
    outcome: res.data.indexing,
  };
}

// ── Streaming chat ──
export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamHandlers {
  onToken: (text: string) => void;
  onSources?: (sources: Source[]) => void;
  onError?: (message: string) => void;
  /**
   * High-level progress from the autonomous agent path ("Planning",
   * "Researching", "Verifying"). Never the model's reasoning — the backend
   * sends a fixed vocabulary of stage labels, not chain-of-thought.
   *
   * /chat never emits these, so this stays undefined on the ordinary path.
   */
  onStatus?: (label: string, stage: string) => void;
  /** A generated image (data URI) returned instead of text. */
  onImage?: (dataUri: string) => void;
}

/**
 * Route chat through POST /agent/task instead of POST /chat.
 *
 * ON by default. /agent/task is a superset of /chat: anything that is not a
 * genuine multi-step goal — a greeting, a one-shot question, a vision turn, or
 * any request when planning is unavailable — is delegated straight back to the
 * ordinary chat stream, with every preference (style, instructions, web toggle,
 * selected documents, history) passed through unchanged. A complex goal
 * additionally gets `status` events.
 *
 * Two independent kill switches, because this changes the path every message
 * takes: set NEXT_PUBLIC_AGENT_TASKS=false here, or AGENT_ORCHESTRATION_ENABLED=false
 * on the backend — either one restores the previous behaviour exactly.
 */
const AGENT_TASKS_ENABLED = process.env.NEXT_PUBLIC_AGENT_TASKS !== 'false';

// Response-style preferences (set in Settings → Appearance), read at send time.
export const STYLE_KEY = 'close_ai_style';
export const CUSTOM_INSTRUCTIONS_KEY = 'close_ai_custom_instructions';
export const WEB_SEARCH_KEY = 'close_ai_web_search'; // 'off' disables live web grounding
export const REASONING_KEY = 'close_ai_reasoning'; // 'on' asks for a slower, deeper answer
// Instructions for the folder the active chat belongs to (kept in sync by AppLayout).
export const FOLDER_INSTRUCTIONS_KEY = 'close_ai_folder_instructions';
// Active persona's system prompt (set in Settings → Personas).
export const PERSONA_PROMPT_KEY = 'close_ai_persona_prompt';

function responseStylePrefs(): {
  style?: string;
  custom_instructions?: string;
  web_search?: boolean;
} {
  if (typeof window === 'undefined') return {};
  try {
    const out: { style?: string; custom_instructions?: string; web_search?: boolean } = {};
    // Each preference is sent only if its feature is enabled platform-wide.
    const style = featureEnabledCached('response_style') ? localStorage.getItem(STYLE_KEY) || '' : '';
    const ci = featureEnabledCached('custom_instructions')
      ? (localStorage.getItem(CUSTOM_INSTRUCTIONS_KEY) || '').trim()
      : '';
    const folder = (localStorage.getItem(FOLDER_INSTRUCTIONS_KEY) || '').trim();
    const persona = featureEnabledCached('personas')
      ? (localStorage.getItem(PERSONA_PROMPT_KEY) || '').trim()
      : '';
    // Persona first (it defines the assistant), then folder (project) context,
    // then the user's global instructions.
    const combined = [persona, folder, ci].filter(Boolean).join('\n\n');
    if (style && style !== 'default') out.style = style;
    if (combined) out.custom_instructions = combined;
    // Off if the user disabled it OR an admin disabled the feature platform-wide.
    if (localStorage.getItem(WEB_SEARCH_KEY) === 'off' || !featureEnabledCached('web_search')) {
      out.web_search = false;
    }
    return out;
  } catch {
    return {};
  }
}

// Multi-doc picker: which uploaded docs to query for a chat (localStorage per chat).
export const activeDocsKey = (chatId: string) => `close_ai_docs_${chatId}`;

function activeDocsFor(chatId: string): string[] | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(activeDocsKey(chatId));
    if (!raw) return undefined;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.length ? arr : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the user has switched "Think longer" on in the composer. */
function thinkLonger(): boolean {
  try {
    return localStorage.getItem(REASONING_KEY) === 'on';
  } catch {
    return false;
  }
}

/** Rate an assistant reply. `null` clears the rating. */
export async function sendFeedback(
  chatId: string,
  messageId: string,
  rating: 1 | -1 | null,
  comment?: string
): Promise<void> {
  if (rating === null) {
    await client.delete(`/feedback/${encodeURIComponent(messageId)}`);
    return;
  }
  await client.post('/feedback', { chat_id: chatId, message_id: messageId, rating, comment });
}

export async function streamQuestion(
  chatId: string,
  question: string,
  history: HistoryMessage[] = [],
  handlers: StreamHandlers,
  image?: string,
  signal?: AbortSignal
): Promise<void> {
  const active_docs = activeDocsFor(chatId);
  const token = getToken();
  // The two endpoints take an identical body; only the path differs. An image
  // turn always uses /chat — vision is not an agent task.
  const path = AGENT_TASKS_ENABLED && !image ? '/agent/task' : '/chat';
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...modelHeader(),
    },
    body: JSON.stringify({
      chat_id: chatId,
      question,
      history,
      image,
      ...responseStylePrefs(),
      ...(active_docs ? { active_docs } : {}),
      ...(thinkLonger() ? { reasoning: true } : {}),
    }),
    signal,
  });

  if (res.status === 401 && token) endSession(token);
  if (!res.ok || !res.body) {
    throw new Error(`Request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';

    for (const chunk of chunks) {
      const line = chunk.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;

      try {
        const evt = JSON.parse(payload) as {
          type: string;
          content?: string;
          sources?: Source[];
          message?: string;
          label?: string;
          stage?: string;
          image?: string;
        };
        if (evt.type === 'token' && evt.content) handlers.onToken(evt.content);
        else if (evt.type === 'sources' && evt.sources) handlers.onSources?.(evt.sources);
        else if (evt.type === 'error') handlers.onError?.(evt.message ?? 'Error');
        else if (evt.type === 'status' && evt.label) handlers.onStatus?.(evt.label, evt.stage ?? '');
        else if (evt.type === 'image' && evt.image) handlers.onImage?.(evt.image);
        // 'task' carries the full plan/step state for debugging. Deliberately
        // not surfaced: it is internal detail, and rendering it would be the
        // chain-of-thought leak the status vocabulary exists to avoid.
      } catch {
        /* ignore malformed chunk */
      }
    }
  }
}

// ── Delete a session's server data (vectors + uploaded file) ──
export async function deleteChat(chatId: string): Promise<void> {
  await client.delete(`/delete/${chatId}`);
}

// ── Media + document generation (slash commands /image, /video, /pdf) ──

/** Generate an image via NVIDIA NIM FLUX.1-schnell. Returns a data: URI. */
export async function generateImage(prompt: string): Promise<string> {
  const res = await client.post<{ image: string }>(
    '/generate/image',
    { prompt },
    { timeout: 120_000 } // image gen can take 30–90s
  );
  return res.data.image;
}

/** Generate a video via Pollinations.ai. Server proxies the MP4 so the API
 *  key stays on the backend; we receive raw bytes and return them as a Blob. */
export async function generateVideo(prompt: string, duration = 5): Promise<Blob> {
  const res = await client.post('/generate/video', { prompt, duration }, {
    responseType: 'blob',
    timeout: 300_000, // up to 5 min for video generation
  });
  return res.data as Blob;
}

/** A generated document: the file bytes plus the server's suggested filename. */
export interface GeneratedFile {
  blob: Blob;
  filename: string;
}

/** Parse the download filename out of a Content-Disposition header. */
function filenameFromHeaders(headers: unknown, fallback: string): string {
  const cd =
    headers && typeof headers === 'object'
      ? ((headers as Record<string, string>)['content-disposition'] ??
         (headers as Record<string, string>)['Content-Disposition'])
      : undefined;
  if (!cd) return fallback;
  // Handles filename="x.xlsx" and RFC 5987 filename*=UTF-8''x.xlsx
  const star = /filename\*=(?:UTF-8'')?["']?([^"';]+)["']?/i.exec(cd);
  const plain = /filename=["']?([^"';]+)["']?/i.exec(cd);
  const raw = (star?.[1] ?? plain?.[1] ?? '').trim();
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function postForFile(
  path: string,
  prompt: string,
  fallback: string
): Promise<GeneratedFile> {
  const res = await client.post(path, { prompt }, {
    responseType: 'blob',
    timeout: 120_000,
  });
  return {
    blob: res.data as Blob,
    filename: filenameFromHeaders(res.headers, fallback),
  };
}

/** Generate a styled PDF document. Returns the file bytes + server filename. */
export async function generatePdf(prompt: string): Promise<GeneratedFile> {
  return postForFile('/generate/pdf', prompt, 'document.pdf');
}

/** Generate an Excel spreadsheet (.xlsx). Returns the file bytes + server filename. */
export async function generateExcel(prompt: string): Promise<GeneratedFile> {
  return postForFile('/generate/excel', prompt, 'spreadsheet.xlsx');
}

/** Generate a Word document (.docx). Returns the file bytes + server filename. */
export async function generateWord(prompt: string): Promise<GeneratedFile> {
  return postForFile('/generate/word', prompt, 'document.docx');
}

/** Generate a PowerPoint presentation (.pptx). Returns the file bytes + server filename. */
export async function generatePpt(prompt: string): Promise<GeneratedFile> {
  return postForFile('/generate/ppt', prompt, 'presentation.pptx');
}

// ── Admin control panel (/admin/* — platform-admin only) ──
export interface AdminStats {
  users: {
    total: number;
    verified: number;
    unverified: number;
    admins: number;
    banned: number;
    new_7d: number;
    new_30d: number;
  };
  content: {
    chats: number;
    api_keys: number;
    active_api_keys: number;
    api_calls: number;
    shared_chats: number;
    memory_users: number;
  };
  signups_by_day: { date: string; count: number }[];
  top_users: { id: number; name: string; email: string; chat_count: number }[];
  system: {
    database: string;
    environment: string;
    providers: { nvidia: boolean; groq: boolean; tavily: boolean; email: boolean };
  };
  recent_signups: {
    id: number;
    name: string;
    email: string;
    is_verified: boolean;
    created_at: string | null;
  }[];
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  is_verified: boolean;
  is_admin: boolean;
  is_banned: boolean;
  api_blocked: boolean; // blocked from the developer API (keys disabled + no new keys)
  is_protected: boolean; // bootstrapped superadmin — can't be demoted/banned/deleted
  created_at: string | null;
  chat_count: number;
  api_key_count: number;
}

export interface AdminUserPatch {
  is_verified?: boolean;
  is_admin?: boolean;
  is_banned?: boolean;
  api_blocked?: boolean;
}

export interface AdminAuditEntry {
  id: number;
  actor_email: string;
  action: string;
  target_email: string | null;
  detail: string | null;
  created_at: string | null;
}

export async function adminStats(): Promise<AdminStats> {
  const res = await client.get<AdminStats>('/admin/stats');
  return res.data;
}

export async function adminListUsers(
  q = '',
  limit = 50,
  offset = 0
): Promise<{ total: number; users: AdminUser[] }> {
  const res = await client.get<{ total: number; users: AdminUser[] }>('/admin/users', {
    params: { q, limit, offset },
  });
  return res.data;
}

export async function adminUpdateUser(id: number, patch: AdminUserPatch): Promise<AdminUser> {
  const res = await client.patch<AdminUser>(`/admin/users/${id}`, patch);
  return res.data;
}

export async function adminDeleteUser(id: number): Promise<void> {
  await client.delete(`/admin/users/${id}`);
}

export async function adminAuditLog(limit = 50): Promise<AdminAuditEntry[]> {
  const res = await client.get<{ entries: AdminAuditEntry[] }>('/admin/audit', {
    params: { limit },
  });
  return res.data.entries ?? [];
}

// Admin view of any user's developer API keys (audit / revoke / delete).
export interface AdminApiKey {
  id: number;
  name: string;
  prefix: string;
  revoked: boolean;
  usage_count: number;
  total_tokens: number;
  created_at?: string | null;
  last_used_at?: string | null;
}

export async function adminUserApiKeys(userId: number): Promise<AdminApiKey[]> {
  const res = await client.get<{ keys: AdminApiKey[] }>(`/admin/users/${userId}/api-keys`);
  return res.data.keys ?? [];
}

export async function adminRevokeApiKey(keyId: number): Promise<void> {
  await client.post(`/admin/api-keys/${keyId}/revoke`);
}

export async function adminDeleteApiKey(keyId: number): Promise<void> {
  await client.delete(`/admin/api-keys/${keyId}`);
}

// ── Developer apps (super-admin: every ck_ key across all users + its KB) ──
export interface AdminApp {
  id: number;
  name: string;
  prefix: string;
  plan: string;
  plan_label: string;
  doc_count: number;
  doc_limit: number;
  near_limit: boolean; // at/over the plan's document limit
  total_size: number; // bytes across all uploaded docs
  usage_count: number;
  total_tokens: number;
  revoked: boolean;
  widget_token: string | null;
  created_at?: string | null;
  last_used_at?: string | null;
  owner_id: number;
  owner_email: string | null;
  owner_name: string | null;
  owner_api_blocked: boolean;
  owner_banned: boolean;
}

export interface AdminAppPlanCount {
  key: string;
  label: string;
  price: string;
  count: number;
}

export interface AdminAppsSummary {
  total_apps: number;
  active_apps: number;
  revoked_apps: number;
  developers: number;
  total_docs: number;
  total_size: number;
  api_calls: number;
  plans: AdminAppPlanCount[];
}

interface AdminAppDocument {
  id: number;
  filename: string;
  file_size: number;
  chunk_count: number;
  uploaded_at: string | null;
}

export interface AdminAppDocuments {
  key_id: number;
  name: string;
  plan: string;
  plan_label: string;
  doc_limit: number;
  owner_email: string | null;
  documents: AdminAppDocument[];
}

interface AdminAppActivityEvent {
  type: string;
  label: string;
  at: string | null;
  detail?: string | null;
}

export interface AdminAppActivity {
  key_id: number;
  events: AdminAppActivityEvent[];
  footprint: {
    plan: string;
    plan_label: string;
    doc_count: number;
    doc_limit: number;
    total_size: number;
    usage_count: number;
    total_tokens: number;
  };
}

export interface AdminListAppsParams {
  q?: string;
  plan?: string;
  status?: 'all' | 'active' | 'revoked';
  sort?: 'recent' | 'created' | 'usage' | 'docs';
  limit?: number;
  offset?: number;
}

export async function adminListApps(
  params: AdminListAppsParams = {}
): Promise<{ total: number; apps: AdminApp[] }> {
  const res = await client.get<{ total: number; apps: AdminApp[] }>('/admin/apps', { params });
  return { total: res.data.total ?? 0, apps: res.data.apps ?? [] };
}

export async function adminAppsSummary(): Promise<AdminAppsSummary> {
  const res = await client.get<AdminAppsSummary>('/admin/apps/summary');
  return res.data;
}

export async function adminAppDocuments(keyId: number): Promise<AdminAppDocuments> {
  const res = await client.get<AdminAppDocuments>(`/admin/api-keys/${keyId}/documents`);
  return res.data;
}

export async function adminAppActivity(keyId: number): Promise<AdminAppActivity> {
  const res = await client.get<AdminAppActivity>(`/admin/api-keys/${keyId}/activity`);
  return res.data;
}

export async function adminSetAppPlan(keyId: number, plan: string): Promise<AdminApp> {
  const res = await client.patch<AdminApp>(`/admin/api-keys/${keyId}`, { plan });
  return res.data;
}

export async function adminDeleteAppDocument(keyId: number, docId: number): Promise<void> {
  await client.delete(`/admin/api-keys/${keyId}/documents/${docId}`);
}

// ── Plan management (super-admin: edit pricing + services per tier) ──
export interface AdminPlan {
  key: string;
  label: string;
  price: string;
  doc_limit: number;
  rate_limit: number;
  blurb: string;
  features: string[];
  sort_order: number;
  active: boolean;
  highlighted: boolean;
  app_count: number;
}

export interface AdminPlanInput {
  key: string;
  label: string;
  price: string;
  doc_limit: number;
  rate_limit: number;
  blurb: string;
  features: string[];
  highlighted: boolean;
  active: boolean;
}

export type AdminPlanPatch = Partial<Omit<AdminPlanInput, 'key'>> & { sort_order?: number };

export async function adminListPlans(): Promise<AdminPlan[]> {
  const res = await client.get<{ plans: AdminPlan[] }>('/admin/plans');
  return res.data.plans ?? [];
}

export async function adminCreatePlan(input: AdminPlanInput): Promise<AdminPlan> {
  const res = await client.post<AdminPlan>('/admin/plans', input);
  return res.data;
}

export async function adminUpdatePlan(key: string, patch: AdminPlanPatch): Promise<AdminPlan> {
  const res = await client.patch<AdminPlan>(`/admin/plans/${key}`, patch);
  return res.data;
}

export async function adminDeletePlan(key: string): Promise<void> {
  await client.delete(`/admin/plans/${key}`);
}

// ── Payment Gateways (admin: manage deposit/withdrawal methods) ──
// The UI uses short field names (deposit/withdrawal); the backend stores
// deposit_enabled/withdrawal_enabled — translate at this boundary so the
// component stays simple.
export interface PaymentGateway {
  id: number;
  name: string;
  description?: string;
  logo?: string;
  deposit: boolean;
  withdrawal: boolean;
  active: boolean;
  provider_code?: string;
}

export interface PaymentGatewayInput {
  name: string;
  description?: string;
  logo?: string;
  deposit: boolean;
  withdrawal: boolean;
  active: boolean;
  provider_code?: string;
}

interface GatewayRow {
  id: number;
  name: string;
  description: string | null;
  logo: string | null;
  deposit_enabled: boolean;
  withdrawal_enabled: boolean;
  active: boolean;
  provider_code: string | null;
}

function gatewayFromRow(r: GatewayRow): PaymentGateway {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? undefined,
    logo: r.logo ?? undefined,
    deposit: r.deposit_enabled,
    withdrawal: r.withdrawal_enabled,
    active: r.active,
    provider_code: r.provider_code ?? undefined,
  };
}

function gatewayToBody(g: Partial<PaymentGatewayInput>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (g.name !== undefined) body.name = g.name;
  if (g.description !== undefined) body.description = g.description;
  if (g.logo !== undefined) body.logo = g.logo;
  if (g.deposit !== undefined) body.deposit_enabled = g.deposit;
  if (g.withdrawal !== undefined) body.withdrawal_enabled = g.withdrawal;
  if (g.active !== undefined) body.active = g.active;
  if (g.provider_code !== undefined) body.provider_code = g.provider_code;
  return body;
}

export async function adminListGateways(): Promise<PaymentGateway[]> {
  const res = await client.get<{ gateways: GatewayRow[] }>('/admin/payment-gateways');
  return (res.data.gateways ?? []).map(gatewayFromRow);
}

export async function adminCreateGateway(input: PaymentGatewayInput): Promise<PaymentGateway> {
  const res = await client.post<GatewayRow>('/admin/payment-gateways', gatewayToBody(input));
  return gatewayFromRow(res.data);
}

export async function adminUpdateGateway(
  id: number,
  patch: Partial<PaymentGatewayInput>,
): Promise<PaymentGateway> {
  const res = await client.patch<GatewayRow>(`/admin/payment-gateways/${id}`, gatewayToBody(patch));
  return gatewayFromRow(res.data);
}

export async function adminDeleteGateway(id: number): Promise<void> {
  await client.delete(`/admin/payment-gateways/${id}`);
}

// ── Fluxway PSP orchestration: live catalog + schema-driven onboarding ──
interface JsonSchemaProp {
  type?: string;
  title?: string;
  description?: string;
  format?: string;
  enum?: string[];
  default?: unknown;
}
interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchemaProp>;
  required?: string[];
}

export interface GatewayTarget {
  id: string;
  name: string;
  logo?: string | null;
  credential_schema?: JsonSchema | null;
  operations: { flow_action_id: string; flow_definition_id: string }[];
}

export interface GatewayCatalog {
  configured: boolean;
  flow_type: string | null;
  targets: GatewayTarget[];
}

export interface GatewayOnboardInput {
  flow_target_id: string;
  name: string;
  credential: Record<string, unknown>;
  description?: string;
  logo?: string;
  provider_code?: string;
}

export async function adminGatewayCatalog(): Promise<GatewayCatalog> {
  const res = await client.get<GatewayCatalog>('/admin/payment-gateways/catalog');
  return res.data;
}

export async function adminOnboardGateway(input: GatewayOnboardInput): Promise<PaymentGateway> {
  const res = await client.post<GatewayRow>('/admin/payment-gateways/onboard', input);
  return gatewayFromRow(res.data);
}

// ── Widget appearance (embeddable chat customization) ──
type CssStatus = 'none' | 'pending' | 'approved' | 'rejected';

/** Owner-side config: render fields + custom-CSS review state. */
export interface OwnerWidgetConfig extends Partial<WidgetConfig> {
  customCssPending?: string;
  cssStatus?: CssStatus;
  cssNote?: string;
  cssSubmittedAt?: string | null;
}

export async function getWidgetConfig(keyId: number): Promise<OwnerWidgetConfig> {
  const res = await client.get<{ config: OwnerWidgetConfig }>(`/api-keys/${keyId}/widget`);
  return res.data.config ?? {};
}

/** Save the instant appearance fields (title/theme/accent/logo/suggestions). CSS is NOT saved here. */
export async function saveWidgetConfig(keyId: number, config: WidgetConfig): Promise<OwnerWidgetConfig> {
  const res = await client.put<{ config: OwnerWidgetConfig }>(`/api-keys/${keyId}/widget`, { config });
  return res.data.config ?? {};
}

/** Submit custom CSS for super-admin review (empty string clears it immediately). */
export async function submitWidgetCss(keyId: number, css: string): Promise<OwnerWidgetConfig> {
  const res = await client.post<{ config: OwnerWidgetConfig }>(`/api-keys/${keyId}/widget/css`, { css });
  return res.data.config ?? {};
}

/** Public — read a widget's appearance by its public token (used by the embed page). */
/** The widget token is unknown or its app was deleted. */
export class InactiveWidgetError extends Error {}

export async function getPublicWidgetConfig(token: string): Promise<Partial<WidgetConfig>> {
  const res = await client.get<{ config: Partial<WidgetConfig>; active?: boolean }>('/v1/rag/config', { params: { app: token } });
  if (res.data.active === false) throw new InactiveWidgetError();
  return res.data.config ?? {};
}

// ── Admin: custom-CSS review queue ──
export interface AdminCssReview {
  key_id: number;
  app_name: string;
  prefix: string;
  owner_email: string | null;
  owner_name: string | null;
  pending_css: string;
  current_css: string;
  status: string;
  submitted_at: string | null;
}

export async function adminListCssReviews(): Promise<{ reviews: AdminCssReview[]; pending: number }> {
  const res = await client.get<{ reviews: AdminCssReview[]; pending: number }>('/admin/css-reviews');
  return { reviews: res.data.reviews ?? [], pending: res.data.pending ?? 0 };
}

export async function adminApproveCss(keyId: number): Promise<void> {
  await client.post(`/admin/css-reviews/${keyId}/approve`);
}

export async function adminRejectCss(keyId: number, note: string): Promise<void> {
  await client.post(`/admin/css-reviews/${keyId}/reject`, { note });
}

// ── Admin: platform-wide widget analytics ──
export interface AdminWidgetAnalytics {
  days: number;
  total_questions: number;
  conversations: number;
  leads: number;
  unanswered: number;
  by_day: { date: string; count: number }[];
  top_apps: { key_id: number; name: string; questions: number }[];
}

export async function adminWidgetAnalytics(days = 30): Promise<AdminWidgetAnalytics> {
  const res = await client.get<AdminWidgetAnalytics>('/admin/widget-analytics', { params: { days } });
  return res.data;
}

// ── Feature flags ──
export type FeatureMap = Record<string, boolean>;

/** Public — the effective platform feature flags (what's enabled for users). */
export async function getFeatures(): Promise<FeatureMap> {
  const res = await client.get<{ features: FeatureMap }>('/features');
  return res.data.features ?? {};
}

/** Admin — read the full flag map. */
export async function adminGetFeatures(): Promise<FeatureMap> {
  const res = await client.get<{ features: FeatureMap }>('/admin/features');
  return res.data.features ?? {};
}

/** Admin — toggle one or more flags; returns the new effective map. */
export async function adminSetFeatures(updates: FeatureMap): Promise<FeatureMap> {
  const res = await client.patch<{ features: FeatureMap }>('/admin/features', {
    features: updates,
  });
  return res.data.features ?? {};
}

// ── Broadcast (admin announcement banner) ──
export type BroadcastLevel = 'info' | 'warning' | 'success';

export interface Broadcast {
  id: number;
  message: string;
  level: BroadcastLevel;
  created_at: string | null;
}

export interface AdminBroadcast extends Broadcast {
  active: boolean;
  created_by: string | null;
}

/** Public — the currently-active announcement, or null. */
export async function getBroadcast(): Promise<Broadcast | null> {
  const res = await client.get<{ broadcast: Broadcast | null }>('/broadcast');
  return res.data.broadcast ?? null;
}

export async function adminListBroadcasts(): Promise<AdminBroadcast[]> {
  const res = await client.get<{ broadcasts: AdminBroadcast[] }>('/admin/broadcasts');
  return res.data.broadcasts ?? [];
}

export async function adminCreateBroadcast(
  message: string,
  level: BroadcastLevel,
  opts?: { subject?: string; emailUsers?: boolean }
): Promise<AdminBroadcast & { emailed?: number }> {
  const res = await client.post<AdminBroadcast & { emailed?: number }>('/admin/broadcasts', {
    message,
    level,
    subject: opts?.subject,
    email_users: opts?.emailUsers ?? false,
  });
  return res.data;
}

/** How many users an email announcement would reach (verified, not banned). */
export async function announcementAudience(): Promise<number> {
  const res = await client.get<{ recipients: number }>('/admin/announcement-audience');
  return res.data.recipients ?? 0;
}

// ── Per-user activity timeline (admin) ──
interface UserActivityEvent {
  type: string;
  label: string | null; // null → frontend maps `type` to a friendly label
  detail: string | null;
  actor: string | null; // admin who performed an action ON this user, if any
  at: string | null;
}
export interface UserActivity {
  footprint: { chats: number; api_keys: number; memory_facts: number; shared_chats: number };
  events: UserActivityEvent[];
}

export async function adminUserActivity(userId: number): Promise<UserActivity> {
  const res = await client.get<UserActivity>(`/admin/users/${userId}/activity`);
  return res.data;
}

export async function adminSetBroadcastActive(id: number, active: boolean): Promise<AdminBroadcast> {
  const res = await client.patch<AdminBroadcast>(`/admin/broadcasts/${id}`, { active });
  return res.data;
}

export async function adminDeleteBroadcast(id: number): Promise<void> {
  await client.delete(`/admin/broadcasts/${id}`);
}

// ── Invites (admin-issued onboarding links) ──
export interface AdminInvite {
  id: number;
  email: string;
  invited_by: string | null;
  accepted: boolean;
  expired: boolean;
  expires_at: string | null;
  created_at: string | null;
  link: string;
}

export async function adminListInvites(): Promise<AdminInvite[]> {
  const res = await client.get<{ invites: AdminInvite[] }>('/admin/invites');
  return res.data.invites ?? [];
}

export async function adminCreateInvite(email: string): Promise<AdminInvite> {
  const res = await client.post<AdminInvite>('/admin/invites', { email });
  return res.data;
}

export async function adminDeleteInvite(id: number): Promise<void> {
  await client.delete(`/admin/invites/${id}`);
}

/** Public — validate an invite link (drives the accept screen). */
export interface InviteCheck {
  email: string;
  valid: boolean;
}

export async function checkInvite(token: string): Promise<InviteCheck> {
  const res = await client.get<InviteCheck>(`/invite/${token}`);
  return res.data;
}

/** Public — accept an invite: set name + password, returns an auth token. */
export async function acceptInvite(body: {
  token: string;
  name: string;
  password: string;
  phone?: string;
}): Promise<AuthResult> {
  const res = await client.post<AuthResult>('/invite/accept', body);
  return res.data;
}

// ── Webhooks (admin-registered outbound event notifications) ──
export interface AdminWebhook {
  id: number;
  url: string;
  events: string[];
  enabled: boolean;
  created_by: string | null;
  last_status: string | null;
  last_triggered_at: string | null;
  created_at: string | null;
  secret?: string; // returned ONCE, only on creation
}

export async function adminListWebhooks(): Promise<{ webhooks: AdminWebhook[]; events: string[] }> {
  const res = await client.get<{ webhooks: AdminWebhook[]; events: string[] }>('/admin/webhooks');
  return { webhooks: res.data.webhooks ?? [], events: res.data.events ?? [] };
}

export async function adminCreateWebhook(url: string, events: string[]): Promise<AdminWebhook> {
  const res = await client.post<AdminWebhook>('/admin/webhooks', { url, events });
  return res.data;
}

export async function adminUpdateWebhook(
  id: number,
  patch: { enabled?: boolean; events?: string[] }
): Promise<AdminWebhook> {
  const res = await client.patch<AdminWebhook>(`/admin/webhooks/${id}`, patch);
  return res.data;
}

export async function adminDeleteWebhook(id: number): Promise<void> {
  await client.delete(`/admin/webhooks/${id}`);
}

/** Send a sample event now; returns the delivery status string (e.g. "200"). */
export async function adminTestWebhook(id: number): Promise<string> {
  const res = await client.post<{ ok: boolean; last_status: string | null }>(`/admin/webhooks/${id}/test`);
  return res.data.last_status ?? 'unknown';
}

// ── Per-app RAG knowledge base (built on developer ck_ keys) ──────────────────

export interface PlanTier {
  key: string;
  label: string;
  price: string;
  doc_limit: number;
  blurb: string;
  rate_limit?: number;
  features?: string[];
  highlighted?: boolean;
  active?: boolean;
  sort_order?: number;
}

export interface KbDocument {
  id: number;
  filename: string;
  file_size: number;
  chunk_count: number;
  uploaded_at: string | null;
}

export interface KbInfo {
  key_id: number;
  name: string;
  plan: string;
  doc_limit: number;
  doc_count: number;
  widget_token: string;
  documents: KbDocument[];
}

/** Plan tiers (display-only pricing; doc limits are enforced server-side). */
export async function getPlans(): Promise<PlanTier[]> {
  const res = await client.get<{ plans: PlanTier[] }>('/plans');
  return res.data.plans ?? [];
}

/** Owner view: an app's knowledge base + plan + docs + public widget token. */
export async function getKb(keyId: number): Promise<KbInfo> {
  const res = await client.get<KbInfo>(`/api-keys/${keyId}/kb`);
  return res.data;
}

export async function uploadKbDocument(
  keyId: number,
  file: File
): Promise<KbDocument & { message: string }> {
  const form = new FormData();
  form.append('file', file);
  const res = await client.post<KbDocument & { message: string }>(
    `/api-keys/${keyId}/documents`,
    form
  );
  return res.data;
}

export async function deleteKbDocument(keyId: number, docId: number): Promise<void> {
  await client.delete(`/api-keys/${keyId}/documents/${docId}`);
}

/** End-user RAG chat — authenticated by the public widget token (wk_...). */
export async function ragChat(
  widgetToken: string,
  question: string,
  history: { role: string; content: string }[],
  sessionId?: string
): Promise<{ answer: string; message_id?: number | null; sources: { content: string; filename: string }[] }> {
  const res = await client.post<{ answer: string; message_id?: number | null; sources: { content: string; filename: string }[] }>(
    '/v1/rag/chat',
    { question, history, session_id: sessionId },
    { headers: { 'X-Widget-Token': widgetToken } }
  );
  return res.data;
}

// Public — capture a lead from the embedded widget.
export async function submitWidgetLead(
  widgetToken: string,
  lead: { name?: string; email?: string; message?: string; session_id?: string }
): Promise<void> {
  await client.post('/v1/rag/lead', lead, { headers: { 'X-Widget-Token': widgetToken } });
}

// Public — 👍/👎 on a widget answer.
export async function submitWidgetFeedback(widgetToken: string, messageId: number, value: number): Promise<void> {
  await client.post('/v1/rag/feedback', { message_id: messageId, value }, { headers: { 'X-Widget-Token': widgetToken } });
}

// Owner — LLM-suggest starter questions from the app's documents.
export async function suggestStarterQuestions(keyId: number): Promise<string[]> {
  const res = await client.post<{ questions: string[] }>(`/api-keys/${keyId}/suggest-questions`, {});
  return res.data.questions ?? [];
}

// ── Widget insights (owner): analytics, conversations, leads ──
export interface AppAnalytics {
  total_questions: number;
  window_questions: number;
  conversations: number;
  leads: number;
  days: number;
  helpful: number;
  unhelpful: number;
  unanswered: number;
  by_day: { date: string; count: number }[];
  top_questions: { question: string; count: number }[];
  content_gaps: { question: string; count: number }[];
}

export interface AppConversation {
  session_id: string;
  messages: number;
  started_at: string | null;
  last_at: string | null;
  preview: string;
}

export interface AppTranscriptMessage {
  role: string;
  content: string;
  at: string | null;
}

export interface AppLead {
  id: number;
  name: string | null;
  email: string | null;
  message: string | null;
  at: string | null;
}

export async function getAppAnalytics(keyId: number, days = 30): Promise<AppAnalytics> {
  const res = await client.get<AppAnalytics>(`/api-keys/${keyId}/analytics`, { params: { days } });
  return res.data;
}

export async function getAppConversations(keyId: number): Promise<AppConversation[]> {
  const res = await client.get<{ conversations: AppConversation[] }>(`/api-keys/${keyId}/conversations`);
  return res.data.conversations ?? [];
}

export async function getAppTranscript(keyId: number, sessionId: string): Promise<AppTranscriptMessage[]> {
  const res = await client.get<{ messages: AppTranscriptMessage[] }>(`/api-keys/${keyId}/conversations/${encodeURIComponent(sessionId)}`);
  return res.data.messages ?? [];
}

export async function getAppLeads(keyId: number): Promise<AppLead[]> {
  const res = await client.get<{ leads: AppLead[] }>(`/api-keys/${keyId}/leads`);
  return res.data.leads ?? [];
}

export async function uploadWidgetLogo(keyId: number, file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await client.post<{ logoUrl: string }>(`/api-keys/${keyId}/widget/logo`, fd);
  return res.data.logoUrl;
}

// ── Friday running in this browser ──
export type FridayAction = { type: 'open'; url: string; label: string } | { type: 'timer'; seconds: number };

export interface FridayReply {
  say: string;
  action: FridayAction | null;
}

export async function fridayCommand(text: string, history: { role: 'user' | 'assistant'; content: string }[]): Promise<FridayReply> {
  const utc_offset = -new Date().getTimezoneOffset();
  return (await client.post<FridayReply>('/friday/command', { text: text.slice(0, 1000), history, utc_offset }, { timeout: 60_000 })).data;
}
