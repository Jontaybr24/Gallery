// Turning stored values into text for people.

/** "Canon EOS R5 · RF35mm · 35mm · f/2.8 · 1/250s · ISO 200", skipping whatever is missing. */
export function exifLine(exif) {
  if (!exif) return '';
  const has = (v) => v !== undefined && v !== null && v !== '';
  return [
    exif.camera,
    exif.lens,
    has(exif.focalLength) && `${exif.focalLength}mm`,
    has(exif.aperture) && `f/${exif.aperture}`,
    has(exif.shutter) && `${exif.shutter}s`,
    has(exif.iso) && `ISO ${exif.iso}`,
  ].filter(Boolean).join(' · ');
}

/** "12 May 2024" from a stored local date-time like "2024-05-12T14:03:22". Empty when unknown. */
export function formatDate(takenAt) {
  if (!takenAt) return '';
  const date = new Date(takenAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** plural(1, 'photo') -> "1 photo"; plural(3, 'photo') -> "3 photos". */
export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
