import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import {
  attachSessionCookie,
  createSession,
  destroySession,
  findUserByEmail,
  findUserById,
  isSecureRequest,
  SESSION_COOKIE,
} from '@/server/auth';
import { errorResponse, readJsonBody, AppError } from '@/server/errors';

export async function POST(request: Request) {
  try {
    const body = await readJsonBody<{ userId?: unknown; email?: unknown }>(request);
    let user = null;
    if (typeof body.userId === 'string' && body.userId) {
      user = await findUserById(body.userId);
    } else if (typeof body.email === 'string' && body.email.trim()) {
      user = await findUserByEmail(body.email.trim());
    }
    if (!user) {
      throw new AppError(401, 'That demo account was not found.', 'ACCOUNT_NOT_FOUND');
    }
    // Switching accounts ends the previous session.
    await destroySession((await cookies()).get(SESSION_COOKIE)?.value);
    const { token, expiresAt } = await createSession(user.id);
    const response = NextResponse.json({ user });
    attachSessionCookie(response, token, expiresAt, isSecureRequest(request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
