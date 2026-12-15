import { api, API_BASE_URL } from '../lib/api';
import { decryptMediaForPeer, encryptMediaForPeer } from './e2eeService';

const audioExtension = (mimeType = '') => {
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mpeg')) return 'mp3';
  return 'webm';
};

export const sendVoiceNote = async (friendshipId, audioBlob, duration = 0, purpose = 'CHECKIN', e2eeOptions = null) => {
  try {
    const formData = new FormData();
    let encrypted = false;
    if (e2eeOptions?.userId && e2eeOptions?.peerId && friendshipId) {
      const enc = await encryptMediaForPeer({
        userId: e2eeOptions.userId,
        peerId: e2eeOptions.peerId,
        scopeId: friendshipId,
        blob: audioBlob,
        mimeType: audioBlob?.type || 'audio/webm'
      });
      if (enc.encrypted && enc.ciphertextBlob && enc.e2ee) {
        formData.append('audio', enc.ciphertextBlob, `voice_note_${Date.now()}.enc`);
        formData.append('encrypted', '1');
        formData.append('e2ee', JSON.stringify(enc.e2ee));
        encrypted = true;
      }
    }
    if (!encrypted) {
      const extension = audioExtension(audioBlob?.type);
      formData.append('audio', audioBlob, `voice_note_${Date.now()}.${extension}`);
    }
    formData.append('friendshipId', friendshipId);
    formData.append('duration', String(duration));
    formData.append('purpose', purpose);

    const token = localStorage.getItem('token');
    const response = await fetch(`${API_BASE_URL}/api/voice-notes/upload`, {
      method: 'POST',
      headers: token ? { 'x-auth-token': token } : {},
      body: formData
    });

    let data = null;
    try { data = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new Error(data?.msg || 'Voice note upload failed');
    return { success: true, voiceNoteId: data?._id };
  } catch (error) {
    console.error('Error sending voice note:', error);
    return { success: false, error: error.message };
  }
};

export const getMyVoiceNotes = async () => {
  const notes = await api.get('/voice-notes/my-inbox');
  if (!Array.isArray(notes)) return [];
  return notes.map((note) => ({
    ...note,
    id: note._id,
    audioUrl: note.filePath?.startsWith('http') ? note.filePath : `${API_BASE_URL}${note.filePath || ''}`
  }));
};

export const fetchVoiceNoteAudio = async (audioUrl, e2eeContext = null) => {
  const token = localStorage.getItem('token');
  const response = await fetch(audioUrl, { headers: token ? { 'x-auth-token': token } : {} });
  if (!response.ok) {
    let message = 'Voice note playback failed';
    try { message = (await response.json()).msg || message; } catch { /* keep fallback */ }
    throw new Error(message);
  }
  if (e2eeContext?.encrypted && e2eeContext?.envelope) {
    const ciphertextBuffer = await response.arrayBuffer();
    const decrypted = await decryptMediaForPeer({
      userId: e2eeContext.userId,
      scopeId: e2eeContext.scopeId,
      senderId: e2eeContext.senderId,
      envelope: e2eeContext.envelope,
      ciphertextBuffer
    });
    if (!decrypted.ok || !decrypted.blob) {
      const err = new Error(decrypted.locked ? 'Unlock encrypted messages to play this voice note.' : 'Voice note playback failed');
      if (decrypted.locked) err.code = 'E2EE_LOCKED';
      throw err;
    }
    return decrypted.blob;
  }
  return response.blob();
};

export const markVoiceNoteListened = async (voiceNoteId) => {
  try {
    await api.put(`/voice-notes/${voiceNoteId}/listened`);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
};
