export function safeNextPath(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') return '/';
  if (!input.startsWith('/') || input.startsWith('//') || input.startsWith('/api') || input.includes('\\')) return '/';
  return input;
}
