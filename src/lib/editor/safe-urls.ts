const ATTACHMENT_SRC = /^\/api\/attachments\/att_[\w-]+$/;

export function isSafeLink(url: unknown): url is string {
  return typeof url === 'string' && /^(https?:|mailto:)/i.test(url.trim());
}

export function isSafeImageSrc(src: unknown): src is string {
  return typeof src === 'string' && (ATTACHMENT_SRC.test(src) || /^https:\/\//i.test(src));
}

export function isEmbeddedImage(src: unknown): src is string {
  return typeof src === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src);
}
