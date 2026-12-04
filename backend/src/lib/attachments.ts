import path from 'path';
import { isAttachmentCategory } from './permissions';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const ALLOWED_EXTENSIONS: readonly string[] = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv',
  '.png', '.jpg', '.jpeg', '.msg', '.eml',
];

/** Returns an error message, or null when the upload is acceptable. */
export function validateUpload(
  file: { size: number; originalname: string },
  category: unknown,
): string | null {
  if (!isAttachmentCategory(category)) return 'Invalid attachment category';
  if (file.size === 0) return 'File is empty';
  if (file.size > MAX_ATTACHMENT_BYTES) return 'File exceeds 5 MB';
  const ext = path.extname(sanitizeFilename(file.originalname)).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) return 'File type not allowed';
  return null;
}

const MAX_NAME = 150;

/** Keep only the base name, drop control characters, cap the length but keep the extension. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned) return 'file';
  if (cleaned.length <= MAX_NAME) return cleaned;
  const ext = path.extname(cleaned);
  const stem = cleaned.slice(0, cleaned.length - ext.length);
  return stem.slice(0, MAX_NAME - ext.length) + ext;
}

export function uploadRoot(): string {
  return process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
}

export function resolveStoragePath(tenantId: string, storedName: string): string {
  return path.join(uploadRoot(), tenantId, storedName);
}
