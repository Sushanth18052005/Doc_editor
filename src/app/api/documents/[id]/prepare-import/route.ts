import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { prepareImport } from '@/server/documents';
import { errorResponse, MAX_IMPORT_JSON_BYTES, readJsonBody } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await readJsonBody<{ html?: unknown; pageStyle?: unknown }>(request, MAX_IMPORT_JSON_BYTES);
    return NextResponse.json({ html: await prepareImport(user, id, body) });
  } catch (error) {
    return errorResponse(error);
  }
}
