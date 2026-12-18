import axios from 'axios';

// Backend URL from environment variables, with production Render fallback
const RAW_API_URL =
  (import.meta.env.VITE_API_URL || '').trim() ||
  (import.meta.env.PROD
    ? 'https://datapilot-ai-backend-yo8r.onrender.com'
    : 'http://localhost:8000');

// Normalize trailing slashes and ensure /api suffix appears exactly once
const normalizedUrl = RAW_API_URL.replace(/\/+$/, '');

const API_BASE_URL = normalizedUrl.endsWith('/api')
  ? normalizedUrl
  : `${normalizedUrl}/api`;

// Centralized Axios instance (let Axios set Content-Type per payload so FormData uploads keep multipart boundary)
export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  headers: {
    Accept: 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (config.data instanceof FormData && config.headers) {
    if (typeof config.headers.delete === 'function') {
      config.headers.delete('Content-Type');
    } else {
      delete config.headers['Content-Type'];
    }
  }
  return config;
});

// Centralized API error handling
export function getApiErrorMessage(
  err,
  fallback = 'An unexpected error occurred.'
) {
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  const detailText = detail
    ? (typeof detail === 'string' ? detail : JSON.stringify(detail))
    : '';

  if (!err?.response) {
    return 'Backend unreachable. Please check your network connection or API URL.';
  }

  if (status === 404) {
    return detailText && detailText !== 'Not Found'
      ? `Not found (404): ${detailText}`
      : 'API endpoint not found (404). Verify the API base URL includes /api.';
  }

  if (status === 422) {
    return detailText ? `Invalid request data (422): ${detailText}` : 'Invalid request data (422).';
  }

  if (status === 503) {
    return detailText ? `Database unavailable (503): ${detailText}` : 'Database unavailable (503).';
  }

  if (status >= 500) {
    return detailText ? `Backend internal error (${status}): ${detailText}` : `Backend internal error (${status}).`;
  }

  if (detailText) {
    return detailText;
  }

  if (err?.message) {
    return err.message;
  }

  return fallback;
}
