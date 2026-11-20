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
    const scale = Math.min(1, MAX_LONG_EDGE / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援圖片處理");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.84;
    let blob = await canvasToBlob(canvas, quality);

    while (blob.size > MAX_BYTES && quality > 0.4) {
      quality = Math.max(0.35, quality - 0.14);
      blob = await canvasToBlob(canvas, quality);
    }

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
