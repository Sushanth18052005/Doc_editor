import { slugifyFilename } from '@/lib/format';
import { documentToMarkdown } from '@/lib/import';
import { requireUser } from '@/server/auth';
import { getDocumentForUser } from '@/server/documents';
import { AppError, errorResponse } from '@/server/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const format = new URL(request.url).searchParams.get('format') ?? 'md';
    if (format !== 'md') {
      throw new AppError(400, 'Only Markdown export is supported. Use format=md.', 'UNSUPPORTED_FORMAT');
    }
    const document = await getDocumentForUser(id, user.id);
    if (!document) {
      throw new AppError(404, 'Document not found or you no longer have access.', 'DOCUMENT_NOT_FOUND');
    }
    const markdown = documentToMarkdown(document.title, document.contentHtml, new URL(request.url).origin);
    return new Response(markdown, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slugifyFilename(document.title, 'document')}.md"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
