import { API_ENDPOINTS } from '../config/env';

export function resolveJobBannerUrl(url: string): string {
  if (!url.startsWith('/uploads/job-banners/')) return url;
  return new URL(url, new URL(API_ENDPOINTS.JOBS, window.location.origin)).href;
}
