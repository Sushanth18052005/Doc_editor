export const APP_NAME = 'Ajaia Docs';

export const LIMITS = {
  titleMax: 160,
  contentMaxBytes: 1_000_000,
  importMaxBytes: 3 * 1024 * 1024,
  // Vercel rejects request bodies over about 4.5 MB.
  attachmentMaxBytes: 4 * 1024 * 1024,
  shareRoleMax: 16,
} as const;

export const IMPORT_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'] as const;

export const ATTACHMENT_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.txt',
  '.md',
  '.docx',
  '.csv',
  '.xlsx',
  '.zip',
] as const;

export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'] as const;
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export const IMPORT_ACCEPT =
  '.txt,.md,.markdown,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const ATTACHMENT_ACCEPT = ATTACHMENT_EXTENSIONS.join(',');

export const SUPPORTED_IMPORT_LABEL = '.txt, .md, .docx';
export const SUPPORTED_ATTACHMENT_LABEL = 'PDF, image, TXT, MD, DOCX, CSV, XLSX, or ZIP';
