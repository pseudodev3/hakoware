export const API_BASE_URL = (import.meta.env.API_URL || '').trim().replace(/\/+$/, '');
const API_URL = `${API_BASE_URL}/api`;

const DEFAULT_TIMEOUT_MS = 15000;
const UPLOAD_TIMEOUT_MS = 45000;

export const resolveApiMediaUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^(?:https?:|data:|blob:)/i.test(raw)) return raw;
  if (raw.startsWith('/api/')) return `${API_BASE_URL}${raw}`;
  return raw;
};

export const isAuthInvalidError = (error) => Number(error?.status) === 401;

const handleResponse = async (response, requestToken) => {
  const contentType = response.headers.get('content-type');
  const isJson = contentType && contentType.includes('application/json');
  const data = isJson ? await response.json() : null;
  if (localStorage.getItem('token') !== requestToken) {
    throw Object.assign(new Error('Your session changed. Please try again.'), { code: 'SESSION_CHANGED' });
  }

  if (!response.ok) {
    const error = new Error((data && data.msg) || response.statusText || `Request failed (${response.status})`);
    error.status = response.status;
    error.payload = data;
    throw error;
  }

  return data;
};

const getHeaders = (token) => {
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'x-auth-token': token } : {})
  };
};

const NETWORK_ERROR_RE = /^(?:load failed|failed to fetch|networkerror|network request failed|the internet connection appears to be offline|signal is aborted|the user aborted a request)/i;
const friendlyNetworkError = (error) => {
  const msg = String(error?.message || '').trim();
  if (error?.name === 'AbortError' || error?.name === 'TypeError' || NETWORK_ERROR_RE.test(msg)) {
    return Object.assign(new Error('Could not reach Hakoware right now. Check your connection and try again.'), { code: 'NETWORK_ERROR' });
  }
  return error;
};

const safeFetch = async (url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) => {
  const canAbort = typeof AbortController !== 'undefined' && timeoutMs > 0 && !options.signal;
  const controller = canAbort ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, controller ? { ...options, signal: controller.signal } : options);
  } catch (error) {
    throw friendlyNetworkError(error);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const requestWithJson = async (method, endpoint, data) => {
  const token = localStorage.getItem('token');
  const response = await safeFetch(`${API_URL}${endpoint}`, {
    method,
    headers: getHeaders(token),
    body: JSON.stringify(data)
  });
  return handleResponse(response, token);
};

export const api = {
  get: async (endpoint) => {
    const token = localStorage.getItem('token');
    const response = await safeFetch(`${API_URL}${endpoint}`, { headers: getHeaders(token) });
    return handleResponse(response, token);
  },

  post: (endpoint, data) => requestWithJson('POST', endpoint, data),

  put: (endpoint, data) => requestWithJson('PUT', endpoint, data),

  patch: (endpoint, data) => requestWithJson('PATCH', endpoint, data),

  delete: async (endpoint) => {
    const token = localStorage.getItem('token');
    const response = await safeFetch(`${API_URL}${endpoint}`, {
      method: 'DELETE',
      headers: getHeaders(token)
    });
    return handleResponse(response, token);
  },

  upload: async (endpoint, formData) => {
    const token = localStorage.getItem('token');
    const response = await safeFetch(`${API_URL}${endpoint}`, {
      method: 'POST',
      headers: {
        ...(token ? { 'x-auth-token': token } : {})
      },
      body: formData
    }, UPLOAD_TIMEOUT_MS);
    return handleResponse(response, token);
  }
};
