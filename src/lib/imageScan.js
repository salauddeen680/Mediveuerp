import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';

export async function compressImage(file) {
  let imageSource = file;
  if (file.type === 'image/heic' || /\.heic$/i.test(file.name || '')) {
    try {
      const { default: convertHeic } = await import('heic2any');
      const converted = await convertHeic({ blob: file, toType: 'image/jpeg', quality: 0.85 });
      imageSource = Array.isArray(converted) ? converted[0] : converted;
    } catch { throw new Error('This HEIC photo could not be converted. Try exporting it as JPG.'); }
  }
  let bitmap;
  try { bitmap = await createImageBitmap(imageSource); } catch { throw new Error('This image format could not be opened. Try a JPG or PNG photo.'); }
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This image could not be prepared. Try another photo.');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let quality = 0.75;
  let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  while (blob && blob.size > 1_200_000 && quality > 0.45) {
    quality -= 0.1;
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  }
  if (!blob || blob.size > 1_200_000) throw new Error('Image is too large to prepare. Choose a smaller photo.');
  return blob;
}

export async function pickImage(source, inputRef) {
  if (!Capacitor.isNativePlatform()) {
    if (inputRef?.current) {
      inputRef.current.accept = 'image/*,.jpg,.jpeg,.png,.webp,.heic';
      if (source === CameraSource.CAMERA) inputRef.current.setAttribute('capture', 'environment');
      else inputRef.current.removeAttribute('capture');
      inputRef.current.click();
    }
    return null;
  }
  const photo = await Camera.getPhoto({ quality: 90, allowEditing: false, resultType: CameraResultType.Uri, source, correctOrientation: true });
  const response = await fetch(photo.webPath);
  if (!response.ok) throw new Error('The selected photo could not be loaded.');
  const blob = await response.blob();
  return new File([blob], `medicine-label-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
}

export { CameraSource };
