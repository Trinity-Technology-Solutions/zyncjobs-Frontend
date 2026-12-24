// Environment Configuration
// Only non-sensitive frontend configuration

export const config = {
  // API Configuration
  // Relative URLs use the current origin, including Vite's development proxy.
  API_URL: import.meta.env.VITE_API_URL || '/api',
  SOCKET_URL: import.meta.env.VITE_SOCKET_URL || (
    /^https?:\/\//i.test(import.meta.env.VITE_API_URL || '')
      ? new URL(import.meta.env.VITE_API_URL).origin
      : typeof window !== 'undefined' ? window.location.origin : ''
  ),

  // App Configuration
  APP_NAME: import.meta.env.VITE_APP_NAME || 'ZyncJobs',
  APP_VERSION: import.meta.env.VITE_APP_VERSION || '1.0.0',
  APP_URL: import.meta.env.VITE_APP_URL || 'http://localhost:5173',

  // Analytics Configuration
  GA_TRACKING_ID: import.meta.env.VITE_GA_TRACKING_ID || 'G-0NM343KT24',

  // Feature Flags
  ENABLE_ANALYTICS: import.meta.env.VITE_ENABLE_ANALYTICS === 'true',
  ENABLE_CHAT: import.meta.env.VITE_ENABLE_CHAT !== 'false', // Default true
  ENABLE_AI_FEATURES: import.meta.env.VITE_ENABLE_AI_FEATURES !== 'false', // Default true

  // Environment
  IS_DEVELOPMENT: import.meta.env.DEV,
  IS_PRODUCTION: import.meta.env.PROD,
};

// API Endpoints
export const API_ENDPOINTS = {
  // Base URL
  BASE_URL: config.API_URL.replace(/\/$/, ''),

  // Auth
  LOGIN: `${config.API_URL}/users/login`,
  REGISTER: `${config.API_URL}/users/register`,
  LOGOUT: `${config.API_URL}/users/logout`,
  REFRESH_TOKEN: `${config.API_URL}/users/refresh`,
  FORGOT_PASSWORD: `${config.API_URL}/forgot-password`,
  RESET_PASSWORD: `${config.API_URL}/reset-password`,

  // OTP
  OTP_SEND: `${config.API_URL}/otp/send`,
  OTP_VERIFY: `${config.API_URL}/otp/verify`,
  OTP_RESEND: `${config.API_URL}/otp/resend`,
  BASE: config.API_URL,

  // Jobs
  JOBS: `${config.API_URL}/jobs`,
  JOB_REFRESH: `${config.API_URL}/jobs/:id/refresh`,
  JOB_BULK_REFRESH: `${config.API_URL}/jobs/bulk-refresh`,
  JOB_REFRESH_STATUS: `${config.API_URL}/jobs/:id/refresh-status`,
  SEARCH: `${config.API_URL}/search`,
  SKILLS: `${config.API_URL}/skills`,

  // Applications
  APPLICATIONS: `${config.API_URL}/applications`,

  // Companies
  COMPANIES: `${config.API_URL}/companies`,

  // Chat
  CHAT: `${config.API_URL}/chat`,
  MESSAGES: `${config.API_URL}/messages`,

  // AI Features
  GENERATE_JOB_DESCRIPTION: `${config.API_URL}/generate-job-description`,
  SUGGEST_JOB_TITLES: `${config.API_URL}/suggest-job-titles`,
  SUGGEST_LOCATIONS: `${config.API_URL}/suggest-locations`,
  AI_FLOW_SCORE_CANDIDATE: `${config.API_URL}/ai-flow/score-candidate`,

  // Meetings
  MEETINGS: `${config.API_URL}/meetings`,

  // Interviews
  INTERVIEWS: `${config.API_URL}/interviews`,

  // User
  PROFILE: `${config.API_URL}/profile`,
  USERS: `${config.API_URL}/users`,
  CONTACT: `${config.API_URL}/contact`,
  EMPLOYER_CALLBACK: `${config.API_URL}/contact/callback`,

  // Resume Viewer
  RESUME_VIEWER: `${config.API_URL}/resume-viewer`,

  // Saved Jobs
  SAVED_JOBS: `${config.API_URL}/saved-jobs`,

  // Saved Candidates
  SAVED_CANDIDATES: `${config.API_URL}/saved-candidates`,

  // Surepass GST Verification (sandbox)
  SUREPASS_GST: 'https://kyc-api.surepass.io/api/v1/corporate/gstin',

  // Admin Login
  ADMIN_LOGIN: `${config.API_URL}/users/login`,

  // Admin Invite
  ADMIN_INVITE: `${config.API_URL}/admin/users/invite-admin`,
  ADMIN_CREATE_ADMIN: `${config.API_URL}/admin/users/create-admin`,
  ADMIN_ACCEPT_INVITE: `${config.API_URL}/admin/users/accept-invite`,

  // Candidate Credentialing
  CREDENTIALING: `${config.API_URL}/credentialing`,

  // Career Roadmap
  ROADMAPS: `${config.API_URL}/roadmaps`,

  // Salary Insights
  SALARY_INSIGHTS: `${config.API_URL}/salary-insights`,

  // GDPR
  GDPR_CONSENT: `${config.API_URL}/gdpr/consent`,
  GDPR_PRIVACY_SETTINGS: `${config.API_URL}/gdpr/privacy-settings`,
  GDPR_DOWNLOAD_DATA: `${config.API_URL}/gdpr/download-data`,
  GDPR_DELETE_ACCOUNT: `${config.API_URL}/gdpr/delete-account`,

  // Notifications
  NOTIFICATIONS: `${config.API_URL}/notifications`,
  CANDIDATE_NOTIFICATIONS: `${config.API_URL}/notifications/candidate`,

  // Resume Upload & Processing
  RESUME_UPLOAD: `${config.API_URL}/resume/upload`,
  RESUME_UPLOAD_BULK: `${config.API_URL}/admin/talent/upload`,
  RESUME_PROCESSING_STATUS: `${config.API_URL}/admin/talent/processing-status`,
  RESUME_CANDIDATES: `${config.API_URL}/admin/talent/candidates`,
  RESUME_EMAIL: `${config.API_URL}/admin/talent/email`,

  // Admin
  ADMIN_OVERVIEW: `${config.API_URL}/admin/analytics/overview`,
  ADMIN_USER_GROWTH: `${config.API_URL}/admin/analytics/user-growth`,
  ADMIN_JOB_STATS: `${config.API_URL}/admin/analytics/job-stats`,
  ADMIN_APP_STATS: `${config.API_URL}/admin/analytics/application-stats`,
  ADMIN_TOP_COMPANIES: `${config.API_URL}/admin/analytics/top-companies`,
  ADMIN_TOP_ROLES: `${config.API_URL}/admin/analytics/top-roles`,
  ADMIN_USERS: `${config.API_URL}/admin/users`,
  ADMIN_USER_PERMISSIONS: `${config.API_URL}/admin/users/:id/permissions`,
  ADMIN_JOBS_PENDING: `${config.API_URL}/admin/jobs/pending`,
  ADMIN_SETTINGS: `${config.API_URL}/admin/settings`,
  ADMIN_AUDIT: `${config.API_URL}/admin/audit`,
  ADMIN_NOTIFICATIONS_BROADCAST: `${config.API_URL}/admin/notifications/broadcast`,
  ADMIN_NOTIFICATIONS_QUEUE: `${config.API_URL}/admin/notifications/queue`,
  ADMIN_SYSTEM_HEALTH: `${config.API_URL}/admin/system/health`,
  ADMIN_TALENT_UPLOAD: `${config.API_URL}/admin/talent/upload`,
  ADMIN_TALENT_CANDIDATES: `${config.API_URL}/admin/talent/candidates`,
  ADMIN_TALENT_EMAIL: `${config.API_URL}/admin/talent/email`,
  ADMIN_TALENT_STATS: `${config.API_URL}/admin/talent/stats`,
  ADMIN_REMINDER_EMAIL: `${config.API_URL}/admin/notifications/reminder`,
  ADMIN_EMAIL_STATUS: `${config.API_URL}/admin/notifications/status`,
  ADMIN_ALL_APPLICATIONS: `${config.API_URL}/admin/analytics/all-applications`,

  // Submission Tracker
  TRACKER_ROWS: `${config.API_URL}/admin/tracker/rows`,
  TRACKER_PARSE_RESUME: `${config.API_URL}/admin/tracker/parse-resume`,
  TRACKER_BACKFILL_SUBIDS: `${config.API_URL}/admin/tracker/backfill-subids`,
  TRACKER_ANALYTICS: `${config.API_URL}/admin/tracker/analytics`,
  TRACKER_RECRUITER_ANALYTICS: `${config.API_URL}/admin/tracker/analytics/recruiter`,
};

// Google OAuth base — strips /api suffix to get server root
export const GOOGLE_AUTH_BASE = config.API_URL.replace(/\/api\/?$/, '');

// Legacy exports for backward compatibility
export const API_BASE_URL = config.API_URL;

export default config;

