import { NextResponse } from 'next/server';

import { requireUser } from '@/server/auth';
import { addAttachment } from '@/server/documents';
import { AppError, errorResponse, readFormData } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const form = await readFormData(request);
    const entry = form.get('file');
    if (!entry || typeof entry === 'string') {
      throw new AppError(400, 'Choose a file to upload.', 'FILE_REQUIRED');
    }
    const attachment = await addAttachment(user, id, {
      filename: entry.name,
      mimeType: entry.type,
      bytes: new Uint8Array(await entry.arrayBuffer()),
    });
    return NextResponse.json({ attachment }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
