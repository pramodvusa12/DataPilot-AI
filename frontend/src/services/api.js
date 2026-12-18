
import axios from 'axios';

// Backend URL from Vercel environment variables
const RAW_API_URL =
  import.meta.env.VITE_API_URL ||
  'http://localhost:8000';

// Normalize the URL and ensure /api is included exactly once
const normalizedUrl = RAW_API_URL.trim().replace(/\/+$/, '');

const API_BASE_URL = normalizedUrl.endsWith('/api')
  ? normalizedUrl
  : `${normalizedUrl}/api`;

// Axios instance
export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// Centralized API error handling
export function getApiErrorMessage(
  err,
  fallback = 'An unexpected error occurred.'
) {
  if (err?.response?.data?.detail) {
    return typeof err.response.data.detail === 'string'
      ? err.response.data.detail
      : JSON.stringify(err.response.data.detail);
  }

  if (err?.message) {
    return err.message;
  }

  return fallback;
}
