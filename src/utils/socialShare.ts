import { API_BASE_URL } from '../config/env';

export const generateSocialShareUrl = (job: any): string => {
  const origin = window.location.origin;
  if (job.slug) return `${origin}/jobs/${encodeURIComponent(job.slug)}`;
  const id = job.id || job._id || job.positionId || new URLSearchParams(window.location.search).get('id') || '';
  if (id) return `${origin}/job-detail?${new URLSearchParams({ id: String(id) })}`;
  // fallback to current page URL
  return window.location.href;
};

const generatePreviewUrl = (job: any): string => {
  const id = String(job.id || job._id || '');
  if (/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) && /^https?:\/\//i.test(API_BASE_URL)) {
    const url = new URL(`${API_BASE_URL.replace(/\/$/, '')}/job-share`);
    url.searchParams.set('id', id);
    return url.href;
  }
  return generateSocialShareUrl(job);
};

const salaryPeriods: Record<string, string> = {
  hourly: 'per hour', hour: 'per hour', 'per hour': 'per hour',
  daily: 'per day', day: 'per day', 'per day': 'per day',
  weekly: 'per week', week: 'per week', 'per week': 'per week',
  monthly: 'per month', month: 'per month', 'per month': 'per month',
  yearly: 'per year', annually: 'per year', annual: 'per year',
  year: 'per year', 'per year': 'per year', 'per annum': 'per year',
};

const formatShareSalary = (job: any): string => {
  const min = Number(job.salary?.min ?? job.salaryMin);
  const max = Number(job.salary?.max ?? job.salaryMax);
  const hasMin = Number.isFinite(min) && min > 0;
  const hasMax = Number.isFinite(max) && max > 0;
  if (!hasMin && !hasMax) return '';

  const currency = String(job.salary?.currency || job.currency || 'INR').trim().toUpperCase();
  const formatAmount = new Intl.NumberFormat('en-IN', /^[A-Z]{3}$/.test(currency)
    ? { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 }
    : { maximumFractionDigits: 2 });
  const amount = hasMin && hasMax
    ? (min === max ? formatAmount.format(min) : `${formatAmount.format(min)} – ${formatAmount.format(max)}`)
    : hasMin ? `From ${formatAmount.format(min)}` : `Up to ${formatAmount.format(max)}`;
  const period = salaryPeriods[String(job.salary?.period || '').trim().toLowerCase()]
    || salaryPeriods[String(job.payRate || '').trim().toLowerCase()];
  return period ? `${amount} ${period}` : amount;
};

export const generateJobShareContent = (job: any) => {
  const jobTitle = job.jobTitle || job.title || 'Job Opportunity';
  const company = job.company || 'Company';
  const location = job.location || 'Location not specified';
  const jobType = Array.isArray(job.jobType) ? job.jobType.join(', ') : (job.jobType || 'Full-time');
  const experience = job.experienceRange || job.experienceLevel || '';
  const skills = Array.isArray(job.skills) && job.skills.length ? job.skills.slice(0, 5).join(', ') : '';

  const salary = formatShareSalary(job);

  const shareUrl = generatePreviewUrl(job);
  const companyTag = company.replace(/[^a-zA-Z0-9]/g, '');

  const lines = [
    `*${jobTitle} at ${company}*`,
    ``,
    `Location: ${location}`,
    `Type: ${jobType}`,
    ...(experience ? [`Experience: ${experience}`] : []),
    ...(salary ? [`Salary: ${salary}`] : []),
    ...(skills ? [`Skills: ${skills}`] : []),
    ``,
    `Apply here: ${shareUrl}`,
    ``,
    `#JobAlert #Hiring #${companyTag} #Opportunity #Jobs`
  ];

  return {
    title: `${jobTitle} at ${company}`,
    description: `${location} | ${jobType}${experience ? ` | ${experience}` : ''}${salary ? ` | ${salary}` : ''}`,
    text: lines.join('\n'),
    url: shareUrl,
    jobUrl: generateSocialShareUrl(job),
    hashtags: ['Hiring', companyTag, 'Jobs', 'ZyncJobs'],
  };
};

export const shareToLinkedIn = (content: ReturnType<typeof generateJobShareContent>) => {
  const caption = `${content.title}\n\n${content.description}\n\nApply here: ${content.jobUrl}\n\n#JobAlert #Hiring #${content.hashtags[1]} #Opportunity`;
  const composer = new URL('https://www.linkedin.com/feed/');
  composer.search = new URLSearchParams({ shareActive: 'true', text: caption }).toString();
  window.open(composer.href, '_blank', 'width=600,height=600,noopener,noreferrer');
};

export const shareToTwitter = (content: ReturnType<typeof generateJobShareContent>) => {
  const tweetText = `${content.title}\n${content.description}\n\n#${content.hashtags.join(' #')}`;
  const encodedText = encodeURIComponent(tweetText);
  const encodedUrl = encodeURIComponent(content.url);
  window.open(`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedText}`, '_blank', 'width=600,height=400');
};

export const shareToWhatsApp = (content: ReturnType<typeof generateJobShareContent>) => {
  const jobUrl = new URL(content.jobUrl);
  if (jobUrl.pathname.startsWith('/jobs/')) jobUrl.searchParams.set('preview', 'whatsapp');
  const message = content.text.replace(`Apply here: ${content.url}`, `Apply here: ${jobUrl.href}`);
  const encodedMessage = encodeURIComponent(message);
  window.open(`https://wa.me/?text=${encodedMessage}`, '_blank', 'noopener,noreferrer');
};

export const shareToFacebook = (content: ReturnType<typeof generateJobShareContent>) => {
  // Facebook sharer only reads OG tags from the URL server-side.
  // Pass the canonical job URL so Facebook's crawler picks up the OG tags.
  const encodedUrl = encodeURIComponent(content.url);
  window.open(
    `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    '_blank',
    'width=600,height=600,noopener,noreferrer'
  );
};

export const copyToClipboard = async (url: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    try {
      const el = document.createElement('textarea');
      el.value = url;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      return true;
    } catch {
      return false;
    }
  }
};
