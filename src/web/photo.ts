const MAX_EDGE = 2048;
const QUALITY = 0.85;

/**
 * 上傳前先在瀏覽器把照片縮小：手機原圖常常 5 MB 以上，縮到長邊 2048 通常剩幾百 KB，
 * 也順便去掉 EXIF（包含拍攝地點）。GIF 不處理，免得動畫消失。
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d")!;
    // 透明背景轉 JPEG 會變黑，先鋪白底
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (blob) return blob;
  } catch {
    // 瀏覽器解不開的格式就原樣送出，由伺服器決定收不收
  }
  return file;
}
