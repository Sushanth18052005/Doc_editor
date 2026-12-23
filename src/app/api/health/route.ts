import { NextResponse } from 'next/server';

import { pingDatabase } from '@/server/db';
import { errorResponse } from '@/server/errors';

export async function GET() {
  try {
    const ok = await pingDatabase();
    return NextResponse.json(
      { status: ok ? 'ok' : 'degraded', database: ok ? 'reachable' : 'unreachable', time: new Date().toISOString() },
      { status: ok ? 200 : 503 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export const dynamic = 'force-dynamic';
