import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { shareDocument } from '@/server/documents';
import { errorResponse, readJsonBody } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await readJsonBody<{ userId?: unknown; role?: unknown }>(request);
    const document = await shareDocument(user, id, { userId: body.userId, role: body.role });
    return NextResponse.json({ collaborators: document.collaborators });
  } catch (error) {
    return errorResponse(error);
  }
}
