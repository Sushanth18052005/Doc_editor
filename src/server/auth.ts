import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

import { newSessionToken } from '@/lib/ids';
import type { User } from '@/lib/types';

import { dbAll, dbGet, dbRun } from './db';
import { AppError } from './errors';

export const SESSION_COOKIE = 'ajaia_session';
const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

interface UserRow {
  id: string;
  name: string;
  email: string;
  title: string;
  color: string;
  expires_at?: string;
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    title: row.title,
    color: row.color,
  };
}

export async function getSessionUser(): Promise<User | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const row = await dbGet<UserRow>(
      `SELECT u.id, u.name, u.email, u.title, u.color
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?
       LIMIT 1`,
      [token, new Date().toISOString()],
    );
    return row ? toUser(row) : null;
  } catch (error) {
    console.error('[auth] Session lookup failed:', error);
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) {
    throw new AppError(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  }
  return user;
}

export async function listUsers(): Promise<User[]> {
  const rows = await dbAll<UserRow>(
    'SELECT id, name, email, title, color FROM users ORDER BY created_at ASC, name ASC',
  );
  return rows.map(toUser);
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const row = await dbGet<UserRow>(
    'SELECT id, name, email, title, color FROM users WHERE lower(email) = lower(?) LIMIT 1',
    [email],
  );
  return row ? toUser(row) : null;
}

export async function findUserById(id: string): Promise<User | null> {
  const row = await dbGet<UserRow>(
    'SELECT id, name, email, title, color FROM users WHERE id = ? LIMIT 1',
    [id],
  );
  return row ? toUser(row) : null;
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  await dbRun('DELETE FROM sessions WHERE expires_at <= ?', [now.toISOString()]);
  await dbRun(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [token, userId, now.toISOString(), expiresAt.toISOString()],
  );
  return { token, expiresAt };
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await dbRun('DELETE FROM sessions WHERE token = ?', [token]);
}

export function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) return forwardedProto.split(',')[0].trim() === 'https';
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function attachSessionCookie(response: NextResponse, token: string, expiresAt: Date, secure: boolean): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse, secure: boolean): void {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 0,
  });
}
