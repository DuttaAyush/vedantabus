import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  extractGoogleDriveFileId,
  compressAndSaveImage,
  resolvePackageCoverImage,
} from '../../src/utils/imageProcessor';

describe('Unit: Image Processor & Compression (src/utils/imageProcessor.ts)', () => {
  const createdFiles: string[] = [];

  afterAll(() => {
    for (const rel of createdFiles) {
      try {
        const full = path.resolve(__dirname, '../..', rel.replace(/^\/+/, ''));
        if (fs.existsSync(full)) {
          fs.unlinkSync(full);
        }
      } catch {
        // Ignore transient Windows file handle locks in cleanup
      }
    }
  });

  it('extracts Google Drive file IDs from share, open, and lh3 URLs', () => {
    expect(
      extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing')
    ).toBe('1AbCdEfGhIjKlMnOpQr');
    expect(extractGoogleDriveFileId('https://drive.google.com/open?id=XYZ_12345')).toBe('XYZ_12345');
    expect(extractGoogleDriveFileId('https://lh3.googleusercontent.com/d/FILE987')).toBe('FILE987');
    expect(extractGoogleDriveFileId('https://images.unsplash.com/photo-123')).toBeNull();
  });

  it('compresses a raw PNG buffer to WebP with max width 1400 and saves under /uploads/packages', async () => {
    const rawPng = await sharp({
      create: {
        width: 2000,
        height: 1000,
        channels: 3,
        background: { r: 220, g: 80, b: 60 },
      },
    })
      .png()
      .toBuffer();

    const savedRel = await compressAndSaveImage(rawPng, 'packages');
    createdFiles.push(savedRel);

    expect(savedRel).toMatch(/^\/uploads\/packages\/[0-9a-f-]+\.webp$/);
    const fullPath = path.resolve(__dirname, '../..', savedRel.replace(/^\/+/, ''));
    expect(fs.existsSync(fullPath)).toBe(true);

    const meta = await sharp(fs.readFileSync(fullPath)).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(1400);
    expect(meta.height).toBe(700);
  });

  it('preserves local /uploads and /images paths and blocks SSRF localhost URLs', async () => {
    await expect(resolvePackageCoverImage({ imageUrl: '/uploads/packages/abc.webp' })).resolves.toBe(
      '/uploads/packages/abc.webp'
    );
    await expect(resolvePackageCoverImage({ imageUrl: '/images/test.jpg' })).resolves.toBe('/images/test.jpg');
    await expect(resolvePackageCoverImage({ imageUrl: 'http://127.0.0.1:5000/secret.png' })).rejects.toThrow(
      /not allowed/i
    );
  });
});
