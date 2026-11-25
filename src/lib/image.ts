const MAX_LONG_EDGE = 1600;
const MAX_BYTES = 2 * 1024 * 1024; // 2MB per spec §5.1

export interface CompressedImage {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  bytes: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("無法讀取相片，請重試"));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("圖片壓縮失敗"));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality
    );
  });
}

/**
 * Compresses a captured/selected delivery note photo client-side:
 * scales the long edge to <= 1600px and encodes JPEG <= 2MB.
 */
export async function compressInvoiceImage(file: File): Promise<CompressedImage> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(sourceUrl);
    let maxEdge = MAX_LONG_EDGE;
    let width = img.width;
    let height = img.height;
    let blob: Blob | null = null;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援圖片處理");

    for (let attempt = 0; attempt < 3; attempt++) {
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
      width = Math.max(1, Math.round(img.width * scale));
      height = Math.max(1, Math.round(img.height * scale));
      canvas.width = width;
      canvas.height = height;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      let quality = 0.84;
      blob = await canvasToBlob(canvas, quality);

      while (blob.size > MAX_BYTES && quality > 0.4) {
        quality = Math.max(0.35, quality - 0.14);
        blob = await canvasToBlob(canvas, quality);
      }

      if (blob.size <= MAX_BYTES) {
        break;
      }
      maxEdge = Math.round(maxEdge * 0.72);
    }

    if (!blob) throw new Error("圖片壓縮失敗");

    const previewUrl = URL.createObjectURL(blob);
    return {
      blob,
      previewUrl,
      width,
      height,
      bytes: blob.size,
    };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
