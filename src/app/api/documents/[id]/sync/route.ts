import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { syncDocument, type SyncInput } from '@/server/collab';
import { errorResponse, readJsonBody } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await readJsonBody<SyncInput>(request, 4_300_000);
    return NextResponse.json(await syncDocument(user, id, body));
  } catch (error) {
    return errorResponse(error);
  }
}
