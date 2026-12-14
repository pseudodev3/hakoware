import { api, API_BASE_URL } from './api';

const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_EDGE = 1440;
const BLOB_CACHE_LIMIT = 80;

const blobUrlCache = new Map();
const inFlightCache = new Map();

const tokenScope = () => {
  try {
    const token = localStorage.getItem('token') || '';
    return token.slice(-16);
  } catch {
    return '';
  }
};

export const prepareChatPhoto = async (file) => {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose a photo first.');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Choose a photo under 15 MB.');

  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not read that photo.'));
      img.src = sourceUrl;
    });

    const natW = image.naturalWidth || image.width;
    const natH = image.naturalHeight || image.height;
    if (!natW || !natH) throw new Error('Could not read that photo.');

    const scale = Math.min(1, MAX_EDGE / Math.max(natW, natH));
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not prepare that photo.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);

    let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (blob && blob.size > MAX_UPLOAD_BYTES) {
      blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72));
    }
    if (!blob || blob.size > MAX_UPLOAD_BYTES) {
      throw new Error('Choose a smaller photo (under 4 MB).');
    }

    const preparedFile = new File([blob], 'photo.jpg', { type: 'image/jpeg' });
    const previewUrl = URL.createObjectURL(preparedFile);
    return { file: preparedFile, width, height, previewUrl };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
};

export const uploadChatPhoto = async ({ file, width, height, friendshipId = null, connectionId = null }) => {
  const form = new FormData();
  form.append('photo', file);
  if (friendshipId) form.append('friendshipId', String(friendshipId));
  if (connectionId) form.append('connectionId', String(connectionId));
  if (width) form.append('width', String(width));
  if (height) form.append('height', String(height));
  return api.upload('/chat-images/upload', form);
};

export const fetchChatPhotoUrl = async (imageUrl) => {
  const raw = String(imageUrl || '').trim();
  if (!raw) throw new Error('Photo unavailable.');
  if (raw.startsWith('blob:') || raw.startsWith('data:')) return raw;

  const key = `${tokenScope()}:${raw}`;
  if (blobUrlCache.has(key)) {
    const existing = blobUrlCache.get(key);
    blobUrlCache.delete(key);
    blobUrlCache.set(key, existing);
    return existing;
  }

  if (inFlightCache.has(key)) return inFlightCache.get(key);

  const pending = (async () => {
    const token = localStorage.getItem('token') || '';
    const fullUrl = raw.startsWith('/api/') ? `${API_BASE_URL}${raw}` : raw;
    const response = await fetch(fullUrl, {
      headers: token ? { 'x-auth-token': token } : {}
    });
    if (!response.ok) throw new Error('Photo unavailable.');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    blobUrlCache.set(key, objectUrl);
    if (blobUrlCache.size > BLOB_CACHE_LIMIT) {
      const oldestKey = blobUrlCache.keys().next().value;
      const oldestUrl = blobUrlCache.get(oldestKey);
      blobUrlCache.delete(oldestKey);
      if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    }
    return objectUrl;
  })();

  inFlightCache.set(key, pending);
  try {
    return await pending;
  } finally {
    inFlightCache.delete(key);
  }
};
