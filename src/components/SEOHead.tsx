import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SEO_MAP } from '../config/pageSeo';

const BASE = 'https://www.zyncjobs.com';
const DEFAULT_SOCIAL_IMAGE = `${BASE}/images/zyncjobs-og-image.png`;
const initialPathname = typeof window === 'undefined' ? '' : window.location.pathname;

const SEOHead = () => {
  const { pathname, search } = useLocation();
  const companyName = pathname.replace(/\/+$/, '') === '/company-details'
    ? new URLSearchParams(search).get('company')?.trim()
    : undefined;

  useEffect(() => {
    // The initial HTML carries noindex for direct requests to app-only URLs.
    // Remove that initial directive when the SPA moves to a different route.
    if (pathname !== initialPathname) {
      document.head.querySelector('meta[name="robots"][data-app-only]')?.remove();
    }
    if (pathname.startsWith('/jobs/') || pathname === '/job-detail') return;
    let seo = SEO_MAP[pathname] || SEO_MAP['/'];
    let canonical = `${BASE}${pathname}`;

    if (companyName) {
      seo = {
        title: `${companyName} | Company Profile & Jobs | ZyncJobs`,
        description: `Explore ${companyName} on ZyncJobs. View the company profile, open jobs, and employee reviews.`,
      };
      canonical = `${BASE}/company-details?company=${encodeURIComponent(companyName)}`;
    }

    // Fix /dashboard title based on actual user type
    if (pathname === '/dashboard') {
      try {
        const stored = localStorage.getItem('user');
        const userType = stored ? (JSON.parse(stored).userType || JSON.parse(stored).role || JSON.parse(stored).type) : '';
        if (userType === 'candidate' || userType === 'jobseeker') {
          seo = { title: 'Candidate Dashboard | Manage Your Profile on ZyncJobs', description: 'View and manage your profile, applications, interviews, and job recommendations from your ZyncJobs candidate dashboard.' };
        }
      } catch { /* use default */ }
    }

    // Title
    document.title = seo.title;

    // Description
    let desc = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    if (!desc) { desc = document.createElement('meta'); desc.setAttribute('name', 'description'); document.head.appendChild(desc); }
    desc.setAttribute('content', seo.description);

    // Canonical
    let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!link) { link = document.createElement('link'); link.setAttribute('rel', 'canonical'); document.head.appendChild(link); }
    link.setAttribute('href', canonical);

    // Reset social tags that may have been set by a job detail page.
    const socialTags = [
      ['property', 'og:url', canonical],
      ['property', 'og:title', seo.title],
      ['property', 'og:description', seo.description],
      ['property', 'og:image', DEFAULT_SOCIAL_IMAGE],
      ['property', 'og:image:secure_url', DEFAULT_SOCIAL_IMAGE],
      ['property', 'og:image:alt', 'ZyncJobs - AI-Powered Job Portal'],
      ['name', 'twitter:url', canonical],
      ['name', 'twitter:title', seo.title],
      ['name', 'twitter:description', seo.description],
      ['name', 'twitter:image', DEFAULT_SOCIAL_IMAGE],
    ];
    for (const [attribute, key, content] of socialTags) {
      let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attribute, key);
        document.head.appendChild(tag);
      }
      tag.content = content;
    }
  }, [pathname, companyName]);

  return null;
};

export default SEOHead;
