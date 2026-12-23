import { NextResponse } from 'next/server';

export class AppError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, message: string, code = 'REQUEST_FAILED', details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      { error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) },
      { status: error.status },
    );
  }
  const status =
    typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
      ? error.status
      : 500;
  if (status >= 500) {
    console.error('[api] Unhandled error:', error);
  }
  return NextResponse.json(
    { error: 'Something went wrong. Please try again.', code: 'INTERNAL_ERROR' },
    { status: 500 },
  );
}

const MAX_JSON_BYTES = 650_000;
/** For requests that can carry pictures from an imported file. */
export const MAX_IMPORT_JSON_BYTES = 4_300_000;

export async function readJsonBody<T extends object>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new AppError(415, 'Expected a JSON request body.', 'UNSUPPORTED_MEDIA_TYPE');
  }
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new AppError(413, 'Request body is too large.', 'BODY_TOO_LARGE');
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    throw new AppError(400, 'Could not read the request body.', 'INVALID_BODY');
  }
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new AppError(413, 'Request body is too large.', 'BODY_TOO_LARGE');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || '{}');
  } catch {
    throw new AppError(400, 'Request body is not valid JSON.', 'INVALID_JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new AppError(400, 'Request body must be a JSON object.', 'INVALID_JSON');
  }
  return parsed as T;
}

export async function readFormData(request: Request): Promise<FormData> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw new AppError(415, 'Expected a multipart form upload.', 'UNSUPPORTED_MEDIA_TYPE');
  }
  try {
    return await request.formData();
  } catch {
    throw new AppError(400, 'Could not read the uploaded file.', 'INVALID_FORM_DATA');
  }
}
