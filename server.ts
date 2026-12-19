import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createHttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAILS = new Set(
  [
    'pkimc2210@gmail.com',
    'ngannamsongnilevanchay@gmail.ccom',
    'ngannamsongnilevanchay@gmail.com',
    (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  ].filter(Boolean)
);
const FIREBASE_PROJECT_ID = (() => {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed?.projectId) return parsed.projectId;
    }
  } catch {
    // Fallback below
  }
  return 'loyal-shelter-27cdj';
})();

const GOOGLE_CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedGoogleCerts: Record<string, string> = {};
let cachedGoogleCertsExpiresAt = 0;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedGoogleCerts).length > 0 && now < cachedGoogleCertsExpiresAt) {
    return cachedGoogleCerts;
  }
  const resp = await fetch(GOOGLE_CERT_URL);
  if (!resp.ok) {
    throw new Error(`Could not fetch Google certs: ${resp.status}`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedGoogleCerts = certs;
  cachedGoogleCertsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<AuthTokenPayload | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      !payload.sub ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.email !== 'string' ||
      payload.email_verified !== true
    ) {
      return null;
    }

    let certs = await fetchGooglePublicCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureBuf = Buffer.from(sigB64, 'base64url');
    if (!verifier.verify(certPem, signatureBuf)) return null;

    const cleanEmail = payload.email.trim().toLowerCase();
    return {
      sub: payload.sub,
      email: cleanEmail,
      role: ADMIN_EMAILS.has(cleanEmail) ? 'admin' : 'reader',
      name: payload.name || cleanEmail.split('@')[0] || 'User',
      exp: payload.exp * 1000,
    };
  } catch {
    return null;
  }
}
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const AUTH_DATA_DIR = path.resolve(__dirname, '.data');
const SESSION_SECRET_PATH = path.join(AUTH_DATA_DIR, 'session-secret');
const AUTH_STORE_PATH = path.join(AUTH_DATA_DIR, 'auth-users.json');
const ARCHIVE_COMICS_PATH = path.join(AUTH_DATA_DIR, 'archive-comics.json');
const CHAPTER_ACCESS_PATH = path.join(AUTH_DATA_DIR, 'chapter-access.json');
const READER_WATERMARK_PATH = path.join(AUTH_DATA_DIR, 'reader-watermark.json');
const STUDIO_STATE_PATH = path.join(AUTH_DATA_DIR, 'studio-state.json');
const MEDIA_DIR = path.join(AUTH_DATA_DIR, 'media');

function loadOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  try {
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    if (!fs.existsSync(AUTH_DATA_DIR)) {
      fs.mkdirSync(AUTH_DATA_DIR, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();

// One-way salted scrypt verifier for primary admin bootstrap when .data/ is freshly initialized
const DEFAULT_ADMIN_ACCOUNT: StoredAuthAccount = {
  id: 'user-admin-primary',
  name: 'Ngàn Năm Sông Nile',
  email: 'ngannamsongnilevanchay@gmail.ccom',
  role: 'admin',
  salt: '7716bc2f40b0dbb9fef233e7b6e639fa',
  passwordHash:
    '20b702f6c1cf34606208cc445789afe57928228470f56913d4131f11c1d0ce9bde801b9a3745390ae2316f92dc30d187851e0282d17bcc741b0f12223d4c010b',
  createdAt: '2026-01-01T00:00:00.000Z',
};

interface StoredAuthAccount {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'reader';
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface AuthTokenPayload {
  sub: string;
  email: string;
  role: 'admin' | 'reader';
  name: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthTokenPayload;
}

function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordScrypt(password: string, salt: string, storedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function timingSafeStringCompare(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signAuthToken(payload: AuthTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyAuthToken(token: string): AuthTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringCompare(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as AuthTokenPayload;
    if (
      !parsed ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.email !== 'string' ||
      (parsed.role !== 'admin' && parsed.role !== 'reader') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function loadAuthAccounts(): StoredAuthAccount[] {
  try {
    if (!fs.existsSync(AUTH_STORE_PATH)) return [];
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredAuthAccount =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as StoredAuthAccount).email === 'string' &&
        typeof (item as StoredAuthAccount).passwordHash === 'string'
    );
  } catch {
    return [];
  }
}

function persistAuthAccounts(accounts: StoredAuthAccount[]): void {
  try {
    if (!fs.existsSync(AUTH_DATA_DIR)) {
      fs.mkdirSync(AUTH_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(AUTH_STORE_PATH, JSON.stringify(accounts, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist auth store to disk:', err);
  }
}

const authAccounts: StoredAuthAccount[] = loadAuthAccounts();
if (!authAccounts.some((a) => a.role === 'admin' && ADMIN_EMAILS.has(a.email.toLowerCase()))) {
  authAccounts.unshift({ ...DEFAULT_ADMIN_ACCOUNT });
  persistAuthAccounts(authAccounts);
}

interface StoredChapterPage {
  id: string;
  src: string;
  orientation: 'vertical' | 'horizontal';
  width?: number;
  height?: number;
  caption?: string;
}

interface StoredComicChapter {
  id: string;
  comicId: string;
  chapterNumber: number;
  title: string;
  thumbnailUrl?: string;
  updatedAt: string;
  pages: StoredChapterPage[];
  pageCount?: number;
}

interface StoredComicSeries {
  id: string;
  title: string;
  author: string;
  coverUrl: string;
  description: string;
  genres: string[];
  status: 'ongoing' | 'completed';
  views: number;
  updatedAt: string;
  isPrivateVip: boolean;
  isHot: boolean;
  isHidden: boolean;
  chapters: StoredComicChapter[];
}

type ChapterAccessStore = Record<string, Record<string, number[]>>;

function loadArchiveComics(): StoredComicSeries[] {
  try {
    if (!fs.existsSync(ARCHIVE_COMICS_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(ARCHIVE_COMICS_PATH, 'utf8')) as unknown;
    return Array.isArray(parsed) ? (parsed as StoredComicSeries[]) : [];
  } catch {
    return [];
  }
}

function persistArchiveComics(comics: StoredComicSeries[]): void {
  try {
    if (!fs.existsSync(AUTH_DATA_DIR)) {
      fs.mkdirSync(AUTH_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ARCHIVE_COMICS_PATH, JSON.stringify(comics, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist archive comics to disk:', err);
  }
}

function loadChapterAccess(): ChapterAccessStore {
  try {
    if (!fs.existsSync(CHAPTER_ACCESS_PATH)) return {};
    const parsed = JSON.parse(fs.readFileSync(CHAPTER_ACCESS_PATH, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as ChapterAccessStore;
  } catch {
    return {};
  }
}

function persistChapterAccess(store: ChapterAccessStore): void {
  try {
    if (!fs.existsSync(AUTH_DATA_DIR)) {
      fs.mkdirSync(AUTH_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CHAPTER_ACCESS_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist chapter access store to disk:', err);
  }
}

let archiveComicsStore: StoredComicSeries[] = loadArchiveComics();
const chapterAccessStore: ChapterAccessStore = loadChapterAccess();

interface StoredReaderWatermark {
  src: string;
  scalePercent: number;
  opacityPercent: number;
  posXPercent: number;
  posYPercent: number;
}

function loadReaderWatermark(): StoredReaderWatermark | null {
  try {
    if (!fs.existsSync(READER_WATERMARK_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(READER_WATERMARK_PATH, 'utf8')) as Partial<StoredReaderWatermark>;
    if (!parsed || typeof parsed.src !== 'string' || !parsed.src.trim()) return null;
    return {
      src: parsed.src,
      scalePercent: Number(parsed.scalePercent) || 35,
      opacityPercent: Number(parsed.opacityPercent) || 35,
      posXPercent: Number.isFinite(Number(parsed.posXPercent)) ? Number(parsed.posXPercent) : 50,
      posYPercent: Number.isFinite(Number(parsed.posYPercent)) ? Number(parsed.posYPercent) : 50,
    };
  } catch {
    return null;
  }
}

function persistReaderWatermark(wm: StoredReaderWatermark | null): void {
  try {
    if (!fs.existsSync(AUTH_DATA_DIR)) {
      fs.mkdirSync(AUTH_DATA_DIR, { recursive: true });
    }
    if (!wm) {
      if (fs.existsSync(READER_WATERMARK_PATH)) fs.unlinkSync(READER_WATERMARK_PATH);
      return;
    }
    fs.writeFileSync(READER_WATERMARK_PATH, JSON.stringify(wm, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist reader watermark config:', err);
  }
}

let readerWatermarkStore: StoredReaderWatermark | null = loadReaderWatermark();

interface StoredStudioState {
  seriesTitle: string;
  pageNaming?: { prefix: string; startNumber: string };
  pages: unknown[];
  activePageId: string;
  defaultFontPref?: unknown;
  customFonts?: unknown[];
  updatedAt: number;
}

function loadStudioState(): StoredStudioState | null {
  try {
    if (!fs.existsSync(STUDIO_STATE_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(STUDIO_STATE_PATH, 'utf8')) as Partial<StoredStudioState>;
    if (!parsed || !Array.isArray(parsed.pages)) return null;
    return {
      seriesTitle: typeof parsed.seriesTitle === 'string' ? parsed.seriesTitle : 'Bộ Truyện Tranh Mới',
      pageNaming: parsed.pageNaming,
      pages: parsed.pages,
      activePageId: typeof parsed.activePageId === 'string' ? parsed.activePageId : '',
      defaultFontPref: parsed.defaultFontPref,
      customFonts: Array.isArray(parsed.customFonts) ? parsed.customFonts : [],
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

function persistStudioState(state: StoredStudioState): void {
  try {
    if (!fs.existsSync(AUTH_DATA_DIR)) {
      fs.mkdirSync(AUTH_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STUDIO_STATE_PATH, JSON.stringify(state), 'utf8');
  } catch (err) {
    console.warn('Could not persist studio state to disk:', err);
  }
}

let studioStateStore: StoredStudioState | null = loadStudioState();

function getOptionalAuthUser(req: Request): AuthTokenPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyAuthToken(token);
}

function toSafeUserDTO(acc: Pick<StoredAuthAccount, 'id' | 'name' | 'email' | 'role' | 'createdAt'>) {
  return {
    id: acc.id,
    name: acc.name,
    email: acc.email,
    role: acc.role,
    createdAt: acc.createdAt,
  };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    return;
  }
  let payload = verifyAuthToken(token);
  if (!payload) {
    payload = await verifyFirebaseIdToken(token);
  }
  if (!payload) {
    res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.' });
    return;
  }
  req.authUser = payload;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  void requireAuth(req, res, () => {
    if (!req.authUser || req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Chỉ tài khoản Quản trị viên mới có quyền thực hiện thao tác này.' });
      return;
    }
    next();
  });
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ExtractedDialogueRaw {
  text: string;
  category: 'normal' | 'shout' | 'thought' | 'narration' | 'sfx';
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
}

const OCR_SYSTEM_INSTRUCTION = `Bạn là chuyên gia biên tập và bóc tách văn bản truyện tranh tiếng Việt (Comic OCR & Typesetting Specialist).
Nhiệm vụ của bạn là đọc toàn bộ chữ tiếng Việt xuất hiện trong trang truyện tranh được cung cấp, ngay cả khi ảnh bị nghiêng, chụp góc chéo, hơi mờ, chữ viết tay, chữ cách điệu hoặc nằm xoay nghiêng.

Quy tắc bắt buộc:
1. Đọc CHÍNH XÁC từng dấu thanh tiếng Việt (sắc, huyền, hỏi, ngã, nặng, ă, â, đ, ê, ô, ơ, ư), chính tả và dấu câu (?, !, ..., —).
2. Tự động GOM NHÓM các dòng chữ nằm trong cùng một bong bóng thoại hoặc cùng một khung dẫn truyện thành một mục duy nhất, có ngắt dòng (\\n) tự nhiên theo hình dáng bong bóng thoại.
3. Phân loại ngữ cảnh (category) chính xác cho từng khung chữ:
   - "normal": Thoại bình thường trong bong bóng tròn/bầu dục.
   - "shout": Hét to, la lớn, bong bóng gai góc, chữ in đậm lớn hoặc kết thúc bằng nhiều dấu chấm than.
   - "thought": Suy nghĩ trong đầu, bong bóng đám mây hoặc không viền nhỏ.
   - "narration": Lời dẫn truyện, khung hình chữ nhật hoặc chú thích cảnh.
   - "sfx": Hiệu ứng âm thanh (VD: RẦM!, BÙM!, XOẸT!, HỰ!, XÀO XẠC...).
4. Ước lượng chính xác tọa độ khung bao (box_2d) theo chuẩn [ymin, xmin, ymax, xmax] trong hệ tọa độ chuẩn hóa từ 0 đến 1000 (0 là mép trên/trái, 1000 là mép dưới/phải của ảnh).
5. Không bỏ sót chữ trong các khung nhỏ, không bịa thêm chữ không có trong ảnh. Bỏ qua số trang nhỏ ở rìa dưới nếu không phải nội dung truyện.`;

const OCR_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    dialogues: {
      type: 'array',
      description: 'Danh sách các khung thoại/văn bản bóc tách được từ trang truyện.',
      items: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: 'Nội dung tiếng Việt đầy đủ dấu, giữ ngắt dòng tự nhiên bằng \\n.',
          },
          category: {
            type: 'string',
            enum: ['normal', 'shout', 'thought', 'narration', 'sfx'],
            description: 'Phân loại ngữ cảnh khung thoại.',
          },
          box_2d: {
            type: 'array',
            items: { type: 'number' },
            description: 'Tọa độ khung bao [ymin, xmin, ymax, xmax] chuẩn hóa từ 0 đến 1000.',
          },
        },
        required: ['text', 'category', 'box_2d'],
      },
    },
  },
  required: ['dialogues'],
};

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;
      const isRetryable = status === 503 || status === 500 || status === 504;
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function normalizeBox(box: unknown): [number, number, number, number] {
  if (Array.isArray(box) && box.length === 4 && box.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    const [ymin, xmin, ymax, xmax] = box.map((v) => Math.max(0, Math.min(1000, v)));
    return [
      Math.min(ymin, ymax),
      Math.min(xmin, xmax),
      Math.max(ymin, ymax),
      Math.max(xmin, xmax),
    ];
  }
  return [100, 100, 250, 350];
}

function normalizeCategory(cat: unknown): ExtractedDialogueRaw['category'] {
  const valid = ['normal', 'shout', 'thought', 'narration', 'sfx'] as const;
  if (typeof cat === 'string' && (valid as readonly string[]).includes(cat)) {
    return cat as ExtractedDialogueRaw['category'];
  }
  return 'normal';
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '50mb' }));

  // --- Auth Endpoints (Stealth: never expose admin identity or setup routes) ---
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPassword) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ Email và Mật khẩu.' });
      return;
    }

    if (ADMIN_EMAILS.has(cleanEmail)) {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPasscode && timingSafeStringCompare(cleanPassword, envPasscode)) {
        const adminDto = {
          id: 'user-admin-primary',
          name: 'Ngàn Năm Sông Nile',
          email: cleanEmail,
          role: 'admin' as const,
          createdAt: new Date().toISOString(),
        };
        const token = signAuthToken({
          sub: adminDto.id,
          email: adminDto.email,
          role: 'admin',
          name: adminDto.name,
          exp: Date.now() + TOKEN_TTL_MS,
        });
        res.json({ token, user: adminDto });
        return;
      }

      const storedAdmin = authAccounts.find(
        (a) => a.role === 'admin' && ADMIN_EMAILS.has(a.email.toLowerCase())
      );
      if (
        !storedAdmin ||
        !verifyPasswordScrypt(cleanPassword, storedAdmin.salt, storedAdmin.passwordHash)
      ) {
        res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
        return;
      }

      const token = signAuthToken({
        sub: storedAdmin.id,
        email: cleanEmail,
        role: 'admin',
        name: storedAdmin.name,
        exp: Date.now() + TOKEN_TTL_MS,
      });
      res.json({
        token,
        user: {
          ...toSafeUserDTO(storedAdmin),
          email: cleanEmail,
        },
      });
      return;
    }

    const found = authAccounts.find((a) => a.email.toLowerCase() === cleanEmail);
    if (!found || !verifyPasswordScrypt(cleanPassword, found.salt, found.passwordHash)) {
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    const token = signAuthToken({
      sub: found.id,
      email: found.email,
      role: found.role,
      name: found.name,
      exp: Date.now() + TOKEN_TTL_MS,
    });
    res.json({ token, user: toSafeUserDTO(found) });
  });

  app.post('/api/auth/register', (req, res) => {
    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };
    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPassword = typeof password === 'string' ? password : '';

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Vui lòng nhập tên hiển thị tối thiểu 2 ký tự.' });
      return;
    }
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      res.status(400).json({ error: 'Địa chỉ email không hợp lệ.' });
      return;
    }
    if (cleanPassword.length < 6) {
      res.status(400).json({ error: 'Mật khẩu cần tối thiểu 6 ký tự.' });
      return;
    }
    if (
      ADMIN_EMAILS.has(cleanEmail) ||
      authAccounts.some((a) => a.email.toLowerCase() === cleanEmail)
    ) {
      res.status(409).json({
        error: 'Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPasswordScrypt(cleanPassword, salt);
    const readerAccount: StoredAuthAccount = {
      id: `user-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName,
      email: cleanEmail,
      role: 'reader',
      salt,
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    authAccounts.push(readerAccount);
    persistAuthAccounts(authAccounts);

    const token = signAuthToken({
      sub: readerAccount.id,
      email: readerAccount.email,
      role: 'reader',
      name: readerAccount.name,
      exp: Date.now() + TOKEN_TTL_MS,
    });

    res.status(201).json({
      token,
      user: toSafeUserDTO(readerAccount),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const u = req.authUser!;
    res.json({
      user: {
        id: u.sub,
        name: u.name,
        email: u.email,
        role: u.role,
      },
    });
  });

  app.get('/api/auth/users', requireAdmin, (_req, res) => {
    res.json({
      users: authAccounts.map((acc) => toSafeUserDTO(acc)),
    });
  });

  // --- Shared Archive Media & Catalog Endpoints ---
  app.post('/api/media', requireAdmin, (req, res) => {
    const { dataUrl } = req.body as { dataUrl?: string };
    if (typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'Thiếu dữ liệu ảnh.' });
      return;
    }
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      res.status(400).json({ error: 'Định dạng ảnh không được hỗ trợ.' });
      return;
    }
    const rawExt = match[1].toLowerCase();
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 25 * 1024 * 1024) {
      res.status(400).json({ error: 'Kích thước ảnh vượt quá giới hạn cho phép.' });
      return;
    }

    try {
      if (!fs.existsSync(MEDIA_DIR)) {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
      }
      const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20);
      const filename = `img_${hash}.${ext}`;
      const destPath = path.join(MEDIA_DIR, filename);
      if (!fs.existsSync(destPath)) {
        fs.writeFileSync(destPath, buffer);
      }
      res.status(201).json({ url: `/api/media/${filename}` });
    } catch (err) {
      console.error('Failed to save media file:', err);
      res.status(500).json({ error: 'Không thể lưu tệp ảnh trên máy chủ.' });
    }
  });

  app.get('/api/media/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|gif)$/i.test(filename)) {
      res.status(400).end();
      return;
    }
    const fullPath = path.join(MEDIA_DIR, filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(fullPath);
  });

  app.get('/api/archive/comics', (req, res) => {
    const authUser = getOptionalAuthUser(req);
    const isAdminUser = Boolean(authUser && authUser.role === 'admin');
    const userEmail = authUser?.email?.trim().toLowerCase() || '';
    const myPermissions = userEmail ? chapterAccessStore[userEmail] || {} : {};

    const filteredComics = archiveComicsStore
      .filter((comic) => isAdminUser || !comic.isHidden)
      .map((comic) => ({
        ...comic,
        chapters: comic.chapters.map((ch) => {
          const allowed =
            isAdminUser ||
            Boolean(myPermissions[comic.id]?.includes(ch.chapterNumber));
          return {
            ...ch,
            pageCount: Array.isArray(ch.pages) ? ch.pages.length : ch.pageCount || 0,
            pages: allowed ? ch.pages : [],
          };
        }),
      }));

    res.json({
      comics: filteredComics,
      myPermissions,
    });
  });

  app.put('/api/archive/comics', requireAdmin, (req, res) => {
    const { comics } = req.body as { comics?: StoredComicSeries[] };
    if (!Array.isArray(comics)) {
      res.status(400).json({ error: 'Danh sách bộ truyện không hợp lệ.' });
      return;
    }
    archiveComicsStore = comics;
    persistArchiveComics(archiveComicsStore);
    res.json({ ok: true, count: archiveComicsStore.length });
  });

  // --- Email Chapter Access Allowlist Endpoints ---
  app.get('/api/access/my', requireAuth, (req: AuthenticatedRequest, res) => {
    const email = req.authUser!.email.trim().toLowerCase();
    res.json({ permissions: chapterAccessStore[email] || {} });
  });

  app.get('/api/access/all', requireAdmin, (_req, res) => {
    res.json({ permissionsByEmail: chapterAccessStore });
  });

  app.post('/api/access/grant', requireAdmin, (req, res) => {
    const { emails, comicId, chapterNumbers } = req.body as {
      emails?: string[];
      comicId?: string;
      chapterNumbers?: number[];
    };

    if (!comicId || typeof comicId !== 'string') {
      res.status(400).json({ error: 'Thiếu mã bộ truyện.' });
      return;
    }
    if (!Array.isArray(emails) || emails.length === 0) {
      res.status(400).json({ error: 'Vui lòng nhập ít nhất 1 địa chỉ Gmail.' });
      return;
    }
    const validChapters = Array.isArray(chapterNumbers)
      ? chapterNumbers.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n > 0)
      : [];
    if (validChapters.length === 0) {
      res.status(400).json({ error: 'Thiếu số tập cần cấp quyền.' });
      return;
    }

    const cleanedEmails = emails
      .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
      .filter((e) => e.includes('@') && e.length >= 5);

    if (cleanedEmails.length === 0) {
      res.status(400).json({ error: 'Địa chỉ Gmail không hợp lệ.' });
      return;
    }

    for (const email of cleanedEmails) {
      if (!chapterAccessStore[email]) {
        chapterAccessStore[email] = {};
      }
      const current = new Set(chapterAccessStore[email][comicId] || []);
      for (const chNum of validChapters) {
        current.add(chNum);
      }
      chapterAccessStore[email][comicId] = Array.from(current).sort((a, b) => a - b);
    }

    persistChapterAccess(chapterAccessStore);
    res.json({ permissionsByEmail: chapterAccessStore });
  });

  app.post('/api/access/revoke', requireAdmin, (req, res) => {
    const { email, comicId, chapterNumbers, revokeAll } = req.body as {
      email?: string;
      comicId?: string;
      chapterNumbers?: number[];
      revokeAll?: boolean;
    };

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !comicId) {
      res.status(400).json({ error: 'Thiếu thông tin email hoặc bộ truyện.' });
      return;
    }

    if (chapterAccessStore[cleanEmail]?.[comicId]) {
      if (revokeAll) {
        delete chapterAccessStore[cleanEmail][comicId];
      } else if (Array.isArray(chapterNumbers)) {
        const removeSet = new Set(chapterNumbers.map((n) => Number(n)));
        const nextList = chapterAccessStore[cleanEmail][comicId].filter(
          (n) => !removeSet.has(n)
        );
        if (nextList.length > 0) {
          chapterAccessStore[cleanEmail][comicId] = nextList;
        } else {
          delete chapterAccessStore[cleanEmail][comicId];
        }
      }
      if (Object.keys(chapterAccessStore[cleanEmail]).length === 0) {
        delete chapterAccessStore[cleanEmail];
      }
      persistChapterAccess(chapterAccessStore);
    }

    res.json({ permissionsByEmail: chapterAccessStore });
  });

  // --- Shared Reader Watermark Endpoints (Admin writes, non-admin readers fetch) ---
  app.get('/api/archive/watermark', (_req, res) => {
    res.json({ watermark: readerWatermarkStore });
  });

  app.put('/api/archive/watermark', requireAdmin, (req, res) => {
    const { src, scalePercent, opacityPercent, posXPercent, posYPercent } = req.body as {
      src?: string;
      scalePercent?: number;
      opacityPercent?: number;
      posXPercent?: number;
      posYPercent?: number;
    };

    const trimmedSrc = typeof src === 'string' ? src.trim() : '';
    if (!trimmedSrc) {
      readerWatermarkStore = null;
      persistReaderWatermark(null);
      res.json({ watermark: null });
      return;
    }

    let finalSrc = trimmedSrc;
    const dataUrlMatch = trimmedSrc.match(
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i
    );
    if (dataUrlMatch) {
      const rawExt = dataUrlMatch[1].toLowerCase();
      const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
      const buffer = Buffer.from(dataUrlMatch[2], 'base64');
      if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
        res.status(400).json({ error: 'Kích thước logo không hợp lệ.' });
        return;
      }
      try {
        if (!fs.existsSync(MEDIA_DIR)) {
          fs.mkdirSync(MEDIA_DIR, { recursive: true });
        }
        const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
        const filename = `wm_${hash}.${ext}`;
        const destPath = path.join(MEDIA_DIR, filename);
        if (!fs.existsSync(destPath)) {
          fs.writeFileSync(destPath, buffer);
        }
        finalSrc = `/api/media/${filename}`;
      } catch (err) {
        console.error('Failed to persist watermark asset:', err);
        res.status(500).json({ error: 'Không thể lưu ảnh logo trên máy chủ.' });
        return;
      }
    } else if (!trimmedSrc.startsWith('/api/media/') && !trimmedSrc.startsWith('/assets/')) {
      res.status(400).json({ error: 'Định dạng nguồn logo không hợp lệ.' });
      return;
    }

    const clamp = (val: number, min: number, max: number, fallback: number) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, n));
    };

    readerWatermarkStore = {
      src: finalSrc,
      scalePercent: clamp(Number(scalePercent), 15, 70, 35),
      opacityPercent: clamp(Number(opacityPercent), 10, 100, 35),
      posXPercent: clamp(Number(posXPercent), 5, 95, 50),
      posYPercent: clamp(Number(posYPercent), 5, 95, 50),
    };
    persistReaderWatermark(readerWatermarkStore);
    res.json({ watermark: readerWatermarkStore });
  });

  // --- Admin-only Studio Workspace Sync Endpoints (PC <-> Phone) ---
  app.get('/api/studio/state', requireAdmin, (_req, res) => {
    res.json({ state: studioStateStore });
  });

  app.put('/api/studio/state', requireAdmin, (req, res) => {
    const body = req.body as Partial<StoredStudioState>;
    if (!body || !Array.isArray(body.pages)) {
      res.status(400).json({ error: 'Dữ liệu Xưởng Dàn Chữ không hợp lệ.' });
      return;
    }

    const updatedAt = Date.now();
    studioStateStore = {
      seriesTitle:
        typeof body.seriesTitle === 'string' && body.seriesTitle.trim()
          ? body.seriesTitle.trim()
          : 'Bộ Truyện Tranh Mới',
      pageNaming: body.pageNaming,
      pages: body.pages,
      activePageId: typeof body.activePageId === 'string' ? body.activePageId : '',
      defaultFontPref: body.defaultFontPref,
      customFonts: Array.isArray(body.customFonts) ? body.customFonts : [],
      updatedAt,
    };
    persistStudioState(studioStateStore);
    res.json({ ok: true, updatedAt });
  });

  app.post('/api/extract-text', requireAdmin, async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Chưa cấu hình GEMINI_API_KEY. Vui lòng kiểm tra khóa API trong mục Settings > Secrets.',
        });
        return;
      }

      const { imageBase64, mimeType, readingDirection } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        readingDirection?: 'rtl' | 'ltr';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Thiếu dữ liệu ảnh nguồn để quét chữ.' });
        return;
      }

      const safeMime =
        typeof mimeType === 'string' && /^image\/(png|jpeg|jpg|webp|gif)$/i.test(mimeType)
          ? mimeType === 'image/jpg'
            ? 'image/jpeg'
            : mimeType
          : 'image/jpeg';

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

      const orderHint =
        readingDirection === 'ltr'
          ? 'Thứ tự đọc truyện: từ trên xuống dưới, từ TRÁI sang PHẢI (Manhwa / Comic).'
          : 'Thứ tự đọc truyện: từ trên xuống dưới, từ PHẢI sang TRÁI (Manga Nhật Bản).';

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          system_instruction: OCR_SYSTEM_INSTRUCTION,
          input: [
            {
              type: 'image',
              mime_type: safeMime,
              data: cleanBase64,
            },
            {
              type: 'text',
              text: `Hãy quét và bóc tách toàn bộ văn bản tiếng Việt trong trang truyện này. ${orderHint} Trả về JSON đúng theo schema với tọa độ box_2d chính xác cho từng khung chữ.`,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: OCR_RESPONSE_SCHEMA,
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Gemini không trả về dữ liệu văn bản. Vui lòng thử lại với ảnh rõ nét hơn.',
        });
        return;
      }

      let parsed: { dialogues?: ExtractedDialogueRaw[] };
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
          throw new Error('Không thể phân tích kết quả JSON từ AI.');
        }
        parsed = JSON.parse(jsonMatch[0]);
      }

      const items = Array.isArray(parsed.dialogues)
        ? parsed.dialogues
            .filter((item) => item && typeof item.text === 'string' && item.text.trim().length > 0)
            .map((item) => ({
              text: item.text.trim(),
              category: normalizeCategory(item.category),
              box: normalizeBox(item.box_2d),
            }))
        : [];

      res.json({ dialogues: items });
    } catch (error: unknown) {
      console.error('Gemini OCR Error:', error);
      const errObj = error as { status?: number; message?: string };
      const status = errObj?.status || 500;
      const msg = errObj?.message || 'Lỗi không xác định khi gọi Gemini AI.';

      if (status === 403 || status === 400 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(status === 403 ? 403 : 400).json({
          error: 'Khóa Gemini API không hợp lệ hoặc thiếu quyền truy cập. Vui lòng kiểm tra trong Settings > Secrets.',
        });
        return;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Đã vượt giới hạn lượt gọi Gemini API. Vui lòng đợi giây lát hoặc kiểm tra hạn mức API trong Settings > Secrets.',
        });
        return;
      }
      res.status(500).json({ error: `Không thể bóc tách chữ: ${msg}` });
    }
  });

  const httpServer = createHttpServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Comic Typesetter Pro server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
