import type { UserRole } from '../types/archive';

export interface AuthUserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthSuccessResponse {
  token: string;
  user: AuthUserDTO;
}

export async function loginWithServer(
  email: string,
  password: string
): Promise<AuthSuccessResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as Partial<AuthSuccessResponse> & { error?: string };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Email hoặc mật khẩu không chính xác.');
  }
  return { token: data.token, user: data.user };
}

export async function registerWithServer(
  name: string,
  email: string,
  password: string
): Promise<AuthSuccessResponse> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  const data = (await res.json()) as Partial<AuthSuccessResponse> & { error?: string };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Không thể đăng ký tài khoản.');
  }
  return { token: data.token, user: data.user };
}

export async function fetchRegisteredUsers(token: string): Promise<AuthUserDTO[]> {
  const res = await fetch('/api/auth/users', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { users?: AuthUserDTO[] };
  return Array.isArray(data.users) ? data.users : [];
}

export async function verifySessionWithServer(token: string): Promise<AuthUserDTO | null> {
  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: AuthUserDTO };
    if (!data.user || !data.user.id || !data.user.email) return null;
    return {
      ...data.user,
      createdAt: data.user.createdAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
