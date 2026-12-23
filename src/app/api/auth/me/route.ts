import { NextResponse } from 'next/server';

import { getSessionUser } from '@/server/auth';
import { errorResponse } from '@/server/errors';

export async function GET() {
  try {
    const user = await getSessionUser();
    return NextResponse.json({ user });
  } catch (error) {
    return errorResponse(error);
  }
}
