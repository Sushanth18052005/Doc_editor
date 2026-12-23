import { NextResponse } from 'next/server';

import { listUsers, requireUser } from '@/server/auth';
import { errorResponse } from '@/server/errors';

export async function GET() {
  try {
    await requireUser();
    const users = await listUsers();
    return NextResponse.json({ users });
  } catch (error) {
    return errorResponse(error);
  }
}
