import { GoogleGenAI } from '@google/genai';

interface Env {
  GEMINI_API_KEY?: string;
  ADMIN_EMAIL?: string;
  FIREBASE_PROJECT_ID?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

interface ExtractedDialogueRaw {
  text: string;
  category: 'normal' | 'shout' | 'thought' | 'narration' | 'sfx';
  box_2d: [number, number, number, number];
}

const DEFAULT_FIREBASE_PROJECT_ID = 'loyal-shelter-27cdj';
const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks: JsonWebKey[] = [];
let cachedJwksExpiresAt = 0;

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function fetchGoogleJwks(forceRefresh = false): Promise<JsonWebKey[]> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks.length > 0 && now < cachedJwksExpiresAt) {
    return cachedJwks;
  }
  const resp = await fetch(GOOGLE_JWK_URL);
  if (!resp.ok) {
    throw new Error(`Không thể tải khóa xác thực Google (${resp.status}).`);
  }
  const data = (await resp.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  const cacheControl = resp.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Number(match[1]) : 3600;
  cachedJwks = keys;
  cachedJwksExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return keys;
}

async function verifyAdminFirebaseToken(
  token: string,
  env: Env
): Promise<{ email: string } | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  if (!header || header.alg !== 'RS256' || !header.kid || !payload) return null;

  const projectId = (env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.email !== 'string' ||
    payload.email_verified !== true
  ) {
    return null;
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
  }
  if (!jwk) return null;

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureBytes.buffer as ArrayBuffer,
    signingInput
  );
  if (!valid) return null;

  const adminEmails = new Set(
    [
      'pkimc2210@gmail.com',
      'ngannamsongnilevanchay@gmail.ccom',
      'ngannamsongnilevanchay@gmail.com',
      (env.ADMIN_EMAIL || '').trim().toLowerCase(),
    ].filter(Boolean)
  );

  const cleanEmail = payload.email.trim().toLowerCase();
  if (!adminEmails.has(cleanEmail)) {
    return null;
  }
  return { email: cleanEmail };
}

function normalizeBox(box: unknown): [number, number, number, number] {
  if (
    Array.isArray(box) &&
    box.length === 4 &&
    box.every((n) => typeof n === 'number' && Number.isFinite(n))
  ) {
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

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'POST, OPTIONS',
    },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  try {
    const authHeader = context.request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return jsonResponse({ error: 'Vui lòng đăng nhập bằng tài khoản Quản trị viên để dùng Gemini AI.' }, 401);
    }

    const admin = await verifyAdminFirebaseToken(token, context.env);
    if (!admin) {
      return jsonResponse(
        { error: 'Phiên đăng nhập không hợp lệ hoặc chỉ tài khoản Quản trị viên mới có quyền quét chữ bằng AI.' },
        403
      );
    }

    const apiKey = (context.env.GEMINI_API_KEY || '')
      .replace(/^["']|["']$/g, '')
      .replace(/\s+/g, '');
    if (!apiKey) {
      return jsonResponse(
        {
          error:
            'Chưa cấu hình biến môi trường GEMINI_API_KEY trên Cloudflare Pages. Hãy vào Cloudflare Pages → Settings → Variables and secrets, thêm GEMINI_API_KEY rồi bấm Retry deployment.',
        },
        500
      );
    }

    let body: {
      imageBase64?: string;
      mimeType?: string;
      readingDirection?: 'rtl' | 'ltr';
    };
    try {
      body = (await context.request.json()) as typeof body;
    } catch {
      return jsonResponse({ error: 'Dữ liệu yêu cầu gửi lên không phải JSON hợp lệ.' }, 400);
    }

    const { imageBase64, mimeType, readingDirection } = body;
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return jsonResponse({ error: 'Thiếu dữ liệu ảnh nguồn để quét chữ.' }, 400);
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

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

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
      return jsonResponse(
        { error: 'Gemini không trả về dữ liệu văn bản. Vui lòng thử lại với ảnh rõ nét hơn.' },
        502
      );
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

    return jsonResponse({ dialogues: items }, 200);
  } catch (error: unknown) {
    console.error('[Cloudflare Pages OCR Error]', error);
    const errObj = error as {
      status?: number;
      statusCode?: number;
      body?: string;
      message?: string;
    };
    const status = errObj?.status || errObj?.statusCode || 500;
    const rawDetail = (() => {
      if (typeof errObj?.body === 'string' && errObj.body.trim()) {
        try {
          const parsedBody = JSON.parse(errObj.body) as {
            error?: { message?: string; status?: string };
          };
          if (parsedBody?.error?.message) {
            return parsedBody.error.status
              ? `${parsedBody.error.status}: ${parsedBody.error.message}`
              : parsedBody.error.message;
          }
        } catch {
          // ignore non-JSON body
        }
      }
      return errObj?.message || 'Lỗi không xác định khi gọi Gemini AI.';
    })();

    const safeDetail = rawDetail.replace(/AIza[0-9A-Za-z_-]+|AQ\.[0-9A-Za-z._-]+/g, '[REDACTED]').slice(0, 320);
    const lowerDetail = safeDetail.toLowerCase();

    if (lowerDetail.includes('user location is not supported')) {
      return jsonResponse(
        {
          error: `Vùng máy chủ Cloudflare Pages hiện tại không được Gemini API hỗ trợ (${safeDetail}). Hãy thử bật Smart Placement trên Cloudflare hoặc triển khai lên Vercel.`,
        },
        400
      );
    }
    if (
      status === 401 ||
      lowerDetail.includes('api_key_invalid') ||
      lowerDetail.includes('api key not valid') ||
      lowerDetail.includes('unauthenticated') ||
      lowerDetail.includes('access_token_type_unsupported')
    ) {
      return jsonResponse(
        {
          error: `Khóa GEMINI_API_KEY bị từ chối (${safeDetail}). Nếu bạn vừa tạo khóa AQ... mới trên Google AI Studio, hãy đợi 1 phút rồi thử lại hoặc tạo khóa mới và dán dạng Secret.`,
        },
        status === 401 ? 401 : 400
      );
    }
    if (status === 403 || lowerDetail.includes('permission_denied')) {
      return jsonResponse(
        {
          error: `Khóa GEMINI_API_KEY bị thiếu quyền truy cập (${safeDetail}). Hãy kiểm tra hạn chế khóa (API restrictions) hoặc trạng thái project trên Google AI Studio.`,
        },
        403
      );
    }
    if (status === 429 || lowerDetail.includes('resource_exhausted')) {
      return jsonResponse(
        {
          error: `Đã vượt giới hạn lượt gọi Gemini API (${safeDetail}). Vui lòng đợi giây lát hoặc kiểm tra hạn mức API key.`,
        },
        429
      );
    }
    return jsonResponse(
      { error: `Không thể bóc tách chữ (HTTP ${status}): ${safeDetail}` },
      status >= 400 && status < 600 ? status : 500
    );
  }
}
