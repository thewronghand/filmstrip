/** 축소 디코드된 비트맵만 보관하고 object URL은 호출자가 해제한다. */
export async function createPreviewThumbnail(original: Blob): Promise<string> {
  const bitmap = await createImageBitmap(original, { resizeWidth: 160, resizeQuality: 'high', imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  try {
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('썸네일을 만들지 못했습니다.');
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('썸네일을 만들지 못했습니다.')), 'image/jpeg', 0.75));
    return URL.createObjectURL(blob);
  } finally {
    bitmap.close();
    canvas.width = 1; canvas.height = 1;
  }
}
