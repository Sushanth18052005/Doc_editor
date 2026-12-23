import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import {
  clearSessionCookie,
  destroySession,
  isSecureRequest,
  SESSION_COOKIE,
} from '@/server/auth';
import { errorResponse } from '@/server/errors';

export async function POST(request: Request) {
  try {
    const store = await cookies();
    await destroySession(store.get(SESSION_COOKIE)?.value);
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response, isSecureRequest(request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
