import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import sharp from 'sharp';

const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');
const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Extracts a Google Drive file ID from common share/view/direct URLs.
 */
export function extractGoogleDriveFileId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase();
    if (!host.includes('drive.google.com') && !host.includes('googleusercontent.com')) {
      return null;
    }
    const fileMatch = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) return fileMatch[1];

    const lhMatch = u.pathname.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (lhMatch?.[1]) return lhMatch[1];

    const idParam = u.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) return idParam;

    return null;
  } catch {
    return null;
  }
}

function isDisallowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '::1' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^169\.254\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

/**
 * Downloads an external image URL (including public Google Drive share links) into a Buffer.
 */
export async function downloadExternalImage(rawUrl: string): Promise<Buffer> {
  const trimmed = rawUrl.trim();
  const driveId = extractGoogleDriveFileId(trimmed);
  const targetUrl = driveId
    ? `https://drive.google.com/uc?export=download&confirm=t&id=${driveId}`
    : trimmed;

  const parsed = new URL(targetUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// image URLs are supported.');
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new Error('Internal or local network image URLs are not allowed.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(targetUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'VedantaBus-ImageFetcher/1.0',
        Accept: 'image/*,*/*;q=0.8',
      },
    });

    if (!res.ok) {
      throw new Error(`Failed to download image (HTTP ${res.status}). Check that the link is publicly accessible.`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error(
        driveId
          ? 'Google Drive returned a webpage instead of an image. Ensure sharing is set to "Anyone with the link (Viewer)".'
          : 'The URL returned HTML instead of an image file.'
      );
    }
    if (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
      throw new Error(`Unsupported file type "${contentType}". Please provide a JPEG, PNG, or WebP image.`);
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0) {
      throw new Error('Downloaded image file is empty.');
    }
    if (arrayBuf.byteLength > MAX_INPUT_BYTES) {
      throw new Error('Image exceeds the 10 MB maximum download size.');
    }
    return Buffer.from(arrayBuf);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Compresses an image buffer with Sharp (max width 1400px, WebP q=80) and saves under /uploads/<subdir>.
 */
export async function compressAndSaveImage(inputBuffer: Buffer, subdir = 'packages'): Promise<string> {
  if (!inputBuffer || inputBuffer.length === 0) {
    throw new Error('Image file is empty.');
  }
  if (inputBuffer.length > MAX_INPUT_BYTES) {
    throw new Error('Image exceeds the 10 MB maximum size.');
  }

  const targetDir = path.join(UPLOADS_ROOT, subdir);
  fs.mkdirSync(targetDir, { recursive: true });

  const filename = `${uuidv4()}.webp`;
  const filePath = path.join(targetDir, filename);

  try {
    await sharp(inputBuffer)
      .rotate()
      .resize({ width: 1400, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(filePath);
  } catch {
    throw new Error('Invalid or corrupted image file. Supported formats: JPEG, PNG, WebP, GIF.');
  }

  return `/uploads/${subdir}/${filename}`;
}

/**
 * Resolves a package cover image from either an uploaded file Buffer or an external/Drive URL.
 * Local `/uploads/...` and `/images/...` paths are preserved without re-downloading.
 */
export async function resolvePackageCoverImage(params: {
  fileBuffer?: Buffer;
  imageUrl?: string;
}): Promise<string | undefined> {
  const { fileBuffer, imageUrl } = params;

  if (fileBuffer && fileBuffer.length > 0) {
    return compressAndSaveImage(fileBuffer, 'packages');
  }

  const cleanUrl = (imageUrl || '').trim();
  if (!cleanUrl) return undefined;

  if (cleanUrl.startsWith('/uploads/') || cleanUrl.startsWith('/images/')) {
    return cleanUrl;
  }

  try {
    const parsed = new URL(cleanUrl);
    if (parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/images/')) {
      const configuredHosts = [
        process.env.BACKEND_PUBLIC_URL,
        process.env.FRONTEND_URL,
        process.env.NEXT_PUBLIC_FRONTEND_URL,
      ]
        .map((raw) => {
          try {
            return raw ? new URL(raw).hostname.toLowerCase() : '';
          } catch {
            return '';
          }
        })
        .filter(Boolean);
      const host = parsed.hostname.toLowerCase();
      if (isDisallowedHost(host) || configuredHosts.includes(host)) {
        return parsed.pathname;
      }
    }
  } catch {
    // Handled below
  }

  if (/^https?:\/\//i.test(cleanUrl)) {
    const downloaded = await downloadExternalImage(cleanUrl);
    return compressAndSaveImage(downloaded, 'packages');
  }

  throw new Error('Cover image URL must start with http://, https://, /uploads/, or /images/.');
}

/**
 * Resolves a stored `/uploads/...` path to an absolute URL using the request host or BACKEND_PUBLIC_URL.
 */
export function resolvePublicImageUrl(req: { protocol?: string; get?: (h: string) => string | undefined }, url: any): any {
  if (typeof url === 'string' && url.startsWith('/uploads/')) {
    const host = typeof req.get === 'function' ? req.get('host') : '';
    const base = (process.env.BACKEND_PUBLIC_URL || (host ? `${req.protocol || 'http'}://${host}` : '')).replace(/\/+$/, '');
    return base ? `${base}${url}` : url;
  }
  return url;
}
