import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { deleteDocument, getDocumentForUser, renameDocument } from '@/server/documents';
import { AppError, errorResponse, readJsonBody } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const document = await getDocumentForUser(id, user.id);
    if (!document) {
      throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
    }
    return NextResponse.json({ document });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (body.title === undefined) {
      throw new AppError(400, 'Send a title to rename the document.', 'EMPTY_UPDATE');
    }
    const title = await renameDocument(user, id, body.title);
    return NextResponse.json({ title });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    await deleteDocument(user, id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
