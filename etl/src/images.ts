import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export interface MediaAsset {
  hash: string;
  originalName: string;
  ext: string;
  originalBytes: number;
  status: 'converted' | 'skipped_non_raster' | 'error';
  storagePath: string | null;
  thumbPath: string | null;
  webpBytes: number;
  thumbBytes: number;
  error?: string;
}

export async function processMediaAssets(
  rawMediaMap: Map<string, { ext: string; buffer: Buffer }>,
  outMediaDir: string,
): Promise<{
  byZipPath: Map<string, MediaAsset>;
  uniqueAssets: MediaAsset[];
}> {
  const drawingsDir = path.join(outMediaDir, 'drawings');
  const thumbsDir = path.join(drawingsDir, 'thumbs');
  await fs.mkdir(thumbsDir, { recursive: true });

  const byHash = new Map<string, MediaAsset>();
  const byZipPath = new Map<string, MediaAsset>();

  const rasterExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff', '.gif']);

  for (const [zipPath, entry] of rawMediaMap.entries()) {
    const hash = crypto.createHash('sha256').update(entry.buffer).digest('hex').slice(0, 16);
    const existing = byHash.get(hash);
    if (existing) {
      byZipPath.set(zipPath, existing);
      continue;
    }

    const ext = entry.ext.toLowerCase();
    const originalName = path.basename(zipPath);

    if (!rasterExts.has(ext)) {
      const asset: MediaAsset = {
        hash,
        originalName,
        ext,
        originalBytes: entry.buffer.length,
        status: 'skipped_non_raster',
        storagePath: null,
        thumbPath: null,
        webpBytes: 0,
        thumbBytes: 0,
        error: `Non-raster media format (${ext}) — skipped automatically`,
      };
      byHash.set(hash, asset);
      byZipPath.set(zipPath, asset);
      continue;
    }

    try {
      const fullRel = `drawings/${hash}.webp`;
      const thumbRel = `drawings/thumbs/${hash}.webp`;
      const fullAbs = path.join(outMediaDir, fullRel);
      const thumbAbs = path.join(outMediaDir, thumbRel);

      const fullBuf = await sharp(entry.buffer, { limitInputPixels: false })
        .rotate()
        .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();

      const thumbBuf = await sharp(fullBuf)
        .resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer();

      await fs.writeFile(fullAbs, fullBuf);
      await fs.writeFile(thumbAbs, thumbBuf);

      const asset: MediaAsset = {
        hash,
        originalName,
        ext,
        originalBytes: entry.buffer.length,
        status: 'converted',
        storagePath: fullRel,
        thumbPath: thumbRel,
        webpBytes: fullBuf.length,
        thumbBytes: thumbBuf.length,
      };
      byHash.set(hash, asset);
      byZipPath.set(zipPath, asset);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const asset: MediaAsset = {
        hash,
        originalName,
        ext,
        originalBytes: entry.buffer.length,
        status: 'error',
        storagePath: null,
        thumbPath: null,
        webpBytes: 0,
        thumbBytes: 0,
        error: msg,
      };
      byHash.set(hash, asset);
      byZipPath.set(zipPath, asset);
    }
  }

  return {
    byZipPath,
    uniqueAssets: Array.from(byHash.values()),
  };
}
