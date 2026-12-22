/**
 * Generates WebP full image + WebP thumbnail in the browser using <canvas>.
 * Eliminates reliance on paid Supabase Image Transformations.
 */
export async function convertBlobToWebpPair(
  inputBlob: Blob,
  fullMax = 1200,
  thumbMax = 300,
): Promise<{ full: Blob; thumb: Blob }> {
  const imgUrl = URL.createObjectURL(inputBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة'));
      el.src = imgUrl;
    });

    const renderToWebp = (maxSize: number, quality: number) =>
      new Promise<Blob>((resolve, reject) => {
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          const ratio = Math.min(maxSize / width, maxSize / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('WebP conversion failed'))),
          'image/webp',
          quality,
        );
      });

    const full = await renderToWebp(fullMax, 0.82);
    const thumb = await renderToWebp(thumbMax, 0.75);
    return { full, thumb };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}
