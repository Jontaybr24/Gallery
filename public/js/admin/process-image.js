// Makes the two small JPEG copies of a photo in the browser. Re-drawing the picture on a canvas drops
// every piece of metadata (EXIF, GPS), so the public copies never carry location data.
import { THUMB, DISPLAY } from './image-settings.js';

const UNREADABLE = "This browser can't read this image. HEIC and RAW files need converting to JPEG first.";

async function decode(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' }); // turned upright, as the camera meant
  } catch (err) {
    if (!(err instanceof TypeError)) throw new Error(UNREADABLE);
  }
  try {
    return await createImageBitmap(file); // older browsers do not know the option
  } catch {
    throw new Error(UNREADABLE);
  }
}

async function toJpeg(bitmap, { longEdge, quality }) {
  const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('Could not make a smaller copy of this image');
  return blob;
}

/** -> { thumb: Blob, display: Blob, width, height } where width and height are the upright size of the original. */
export async function makeDerivatives(file) {
  const bitmap = await decode(file);
  try {
    const thumb = await toJpeg(bitmap, THUMB);
    const display = await toJpeg(bitmap, DISPLAY);
    return { thumb, display, width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}
