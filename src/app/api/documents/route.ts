import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { createDocument, listDocumentsForUser } from '@/server/documents';
import { errorResponse, MAX_IMPORT_JSON_BYTES, readJsonBody } from '@/server/errors';

export async function GET() {
  try {
    const user = await requireUser();
    const documents = await listDocumentsForUser(user.id);
    return NextResponse.json(documents);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await readJsonBody<{ title?: unknown; contentHtml?: unknown; pageStyle?: unknown }>(
      request,
      MAX_IMPORT_JSON_BYTES,
    );
    const document = await createDocument(user, body);
    return NextResponse.json({ document }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
