export const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'pptx', 'txt', 'md'] as const;
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ACCEPT_ATTRIBUTE = '.pdf,.docx,.pptx,.txt,.md';

export function validateUploadFile(file: File): string | null {
  const name = file.name.trim();
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() ?? '' : '';

  if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
    return `Action needed: "${file.name}" is not a supported file type. Upload a PDF, DOCX, PPTX, TXT, or MD file.`;
  }

  if (file.size === 0) {
    return `Action needed: "${file.name}" is empty. Choose a file with content and try again.`;
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `Action needed: "${file.name}" exceeds the 10 MB limit. Compress or split the file and try again.`;
  }

  return null;
}
