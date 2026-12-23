import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { leaveDocument, removeShare } from '@/server/documents';
import { errorResponse } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string; shareId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id, shareId } = await context.params;
    if (shareId === 'me') {
      await leaveDocument(user, id);
      return new NextResponse(null, { status: 204 });
    }
    const document = await removeShare(user, id, shareId);
    return NextResponse.json({ collaborators: document.collaborators });
  } catch (error) {
    return errorResponse(error);
  }
}
