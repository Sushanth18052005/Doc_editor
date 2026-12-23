import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { listVersions, snapshotNow } from '@/server/collab';
import { errorResponse } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    return NextResponse.json({ versions: await listVersions(user, id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    await snapshotNow(user, id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
