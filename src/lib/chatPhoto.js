import { api, API_BASE_URL } from './api';
import { decryptMediaForPeer, encryptMediaForPeer } from '../services/e2eeService';

const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_EDGE = 1440;
const BLOB_CACHE_LIMIT = 80;

const blobUrlCache = new Map();
const inFlightCache = new Map();

if (typeof window !== 'undefined') {
  window.addEventListener('hakoware-e2ee-change', (event) => {
    const status = event?.detail?.status;
    if (status === 'idle' || status === 'locked') {
      for (const [k, url] of blobUrlCache.entries()) {
        if (k.includes(':e2ee:')) {
          URL.revokeObjectURL(url);
          blobUrlCache.delete(k);
        }
      }
    }
  });
}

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

export const uploadChatPhoto = async ({
  file,
  width,
  height,
  friendshipId = null,
  connectionId = null,
  userId = null,
  peerId = null
}) => {
  const form = new FormData();
  const scopeId = friendshipId || connectionId;
  let uploadedEncrypted = false;
  if (userId && peerId && scopeId) {
    const enc = await encryptMediaForPeer({
      userId,
      peerId,
      scopeId,
      blob: file,
      mimeType: file.type || 'image/jpeg'
    });
    if (enc.encrypted && enc.ciphertextBlob && enc.e2ee) {
      form.append('photo', enc.ciphertextBlob, 'photo.enc');
      form.append('encrypted', '1');
      form.append('e2ee', JSON.stringify(enc.e2ee));
      uploadedEncrypted = true;
    }
  }
  if (!uploadedEncrypted) {
    form.append('photo', file);
  }
  if (friendshipId) form.append('friendshipId', String(friendshipId));
  if (connectionId) form.append('connectionId', String(connectionId));
  if (width) form.append('width', String(width));
  if (height) form.append('height', String(height));
  return api.upload('/chat-images/upload', form);
};

export const fetchChatPhotoUrl = async (imageUrl, e2eeContext = null) => {
  const raw = String(imageUrl || '').trim();
  if (!raw) throw new Error('Photo unavailable.');
  if (raw.startsWith('blob:') || raw.startsWith('data:')) return raw;

  const isE2ee = Boolean(e2eeContext?.encrypted && e2eeContext?.envelope);
  const key = isE2ee
    ? `${tokenScope()}:e2ee:${e2eeContext.scopeId || ''}:${raw}`
    : `${tokenScope()}:${raw}`;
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
    let blob;
    if (isE2ee) {
      const ciphertextBuffer = await response.arrayBuffer();
      const decrypted = await decryptMediaForPeer({
        userId: e2eeContext.userId,
        scopeId: e2eeContext.scopeId,
        senderId: e2eeContext.senderId,
        envelope: e2eeContext.envelope,
        ciphertextBuffer
      });
      if (!decrypted.ok || !decrypted.blob) {
        const err = new Error(decrypted.locked ? 'Encrypted photo' : 'Photo unavailable.');
        if (decrypted.locked) err.code = 'E2EE_LOCKED';
        throw err;
      }
      blob = decrypted.blob;
    } else {
      blob = await response.blob();
    }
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

const extensionForMime = (mime = '') => {
  const clean = String(mime).toLowerCase();
  if (clean.includes('png')) return 'png';
  if (clean.includes('webp')) return 'webp';
  if (clean.includes('gif')) return 'gif';
  if (clean.includes('heic')) return 'heic';
  return 'jpg';
};

export const saveChatPhoto = async (photoUrl, { filenamePrefix = 'hakoware-photo' } = {}) => {
  if (!photoUrl) throw new Error('Photo unavailable.');
  const response = await fetch(photoUrl);
  if (!response.ok) throw new Error('Could not save photo.');
  const blob = await response.blob();
  const mime = blob.type || 'image/jpeg';
  const ext = extensionForMime(mime);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `${filenamePrefix}-${stamp}.${ext}`;
  const file = new File([blob], filename, { type: mime });

  const isTouchMobile = typeof window !== 'undefined' && (
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')
  );

  if (isTouchMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Hakoware photo' });
        return { method: 'SHARE', cancelled: false };
      }
    } catch (error) {
      if (error?.name === 'AbortError') return { method: 'SHARE', cancelled: true };
      // Fall through to standard download if Web Share is rejected.
    }
  }

  const downloadUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return { method: 'DOWNLOAD', cancelled: false };
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);
  }
};
