import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { getVersionHtml } from '@/server/collab';
import { errorResponse } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string; versionId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id, versionId } = await context.params;
    return NextResponse.json({ html: await getVersionHtml(user, id, versionId) });
  } catch (error) {
    return errorResponse(error);
  }
}
