// Sizes and limits for uploads. Change a number here to change what the browser makes and accepts.
export const THUMB = { longEdge: 600, quality: 0.82 };    // grid pictures
export const DISPLAY = { longEdge: 2048, quality: 0.88 }; // full-screen pictures

export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
export const MAX_ORIGINAL_MB = 75; // the server accepts 80 MB per request, including the two small copies
