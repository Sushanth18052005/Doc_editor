import { NextResponse } from 'next/server';

import { LIMITS } from '@/lib/constants';
import { countWords } from '@/lib/format';
import { cleanFilename, ImportError, parseImportFile } from '@/lib/import';
import { htmlToPlainText } from '@/lib/sanitize';
import { requireUser } from '@/server/auth';
import { AppError, errorResponse, readFormData } from '@/server/errors';

export async function POST(request: Request) {
  try {
    await requireUser();
    const form = await readFormData(request);
    const entry = form.get('file');
    if (!entry || typeof entry === 'string') {
      throw new AppError(400, 'Choose a file to import.', 'FILE_REQUIRED');
    }
    if (entry.size > LIMITS.importMaxBytes) {
      throw new AppError(413, 'File is larger than the 3 MB import limit.', 'FILE_TOO_LARGE');
    }
    const bytes = new Uint8Array(await entry.arrayBuffer());
    try {
      const parsed = await parseImportFile(entry.name, bytes);
      return NextResponse.json({
        title: parsed.title,
        html: parsed.html,
        sourceFilename: cleanFilename(entry.name),
        sourceType: parsed.sourceType,
        pageStyle: parsed.pageStyle,
        skipped: parsed.skipped,
        wordCount: parsed.wordCount || countWords(htmlToPlainText(parsed.html)),
      });
    } catch (error) {
      if (error instanceof ImportError) {
        throw new AppError(error.status, error.message, error.code);
      }
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
