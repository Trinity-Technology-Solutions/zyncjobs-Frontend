import { resolveJobBannerUrl } from '../utils/jobBannerUrl';
import { ScreeningEditor } from '../components/ScreeningEditor';
import type { ScreeningQuestion } from '../components/ScreeningDrawer';
import React, { useState, useEffect } from 'react';
import { Pencil, Eye } from 'lucide-react';
import Notification from '../components/Notification';
import BackButton from '../components/BackButton';
import { sendAIMessage } from '../services/aiChatService';
import { getCached, setCached, cacheKey } from '../services/aiCache';
import { API_ENDPOINTS } from '../config/constants';
import { generatePositionId } from '../utils/jobMigrationUtils';
import { getCompanyLogo } from '../utils/logoUtils';
import { getCategoryBanner, getCategoryBannerOptions } from '../utils/categoryBannerImages';
import JobBannerUploader from '../components/JobBannerUploader';
import mistralAIService from '../services/mistralAIService';
import { apiFetch } from '../api/apiFetch';
import { getEffectiveEmployerEmail } from '../utils/employerIdUtils';
import AutocompleteCombobox from '../components/AutocompleteCombobox';
import { useJobTitles } from '../utils/jobTitlesData';
import { importJobSkills } from '../utils/importedJobSkills';
import { FRESHER_EXPERIENCE, isFresherExperience, mentionsFresherEligibility } from '../utils/jobExperience';
import { CURRENCIES, DEFAULT_CURRENCY_CODE, getCurrencyByCode, normalizeCurrencyCode } from '../utils/currencyUtils';


interface JobPostingPageProps {
  onNavigate: (page: string) => void;
  user?: any;
  onLogout?: () => void;
  mode?: string;
  parsedData?: any;
}

interface JobData {
  // Step 1: Job Basics
  jobTitle: string;
  locationType: string;
  jobLocation: string;
  expandCandidateSearch: boolean;
  experienceRange: string;
  experienceSelection?: 'fresher' | 'range' | 'unspecified';
  importedDescription?: boolean;
  country: string;
  language: string | string[];
  jobCategory: string;
  priority: string;
  clientName: string;
  jobCode: string;
  reportingManager: string;
  
  // Step 2: Hiring Goals
  hiringTimeline: string;
  numberOfPeople: number;
  workAuth: string[];
  
  // Step 3: Job Details
  jobType: string[];
  
  // Step 4: Pay and Benefits
  payType: string;
  minSalary: string;
  maxSalary: string;
  payRate: string;
  currency: string;
  benefits: string[];
  
  // Step 5: Qualifications
  skills: string[];
  goodToHaveSkills: string[];
  educationLevel: string;
  certifications: string[];
  
  // Step 6: Job Description
  jobDescription: string;
  responsibilities: string[];
  requirements: string[];
  noticePeriod: string;
  urgentNote: string;
  nationalityRestriction: string;
  
  jobHeaderImage: string;

  // Company Information
  companyName: string;
  companyLogo: string;
  companyId: string;
  companyTagline: string;
}

// Normalize any supported salary input into a real numeric value.
// Handles plain numbers, commas, decimals, and K / L / Cr suffixes (case-insensitive).
// Examples: "6.7K" -> 6700, "800" -> 800, "5" -> 5, "6,700" -> 6700, "5L" -> 500000, "1.2Cr" -> 12000000
const parseSalaryNumber = (value: string): number => {
  const s = String(value || '').trim().toLowerCase().replace(/,/g, '');
  if (!s) return 0;
  const match = s.match(/^(\d+(?:\.\d+)?)\s*(k|l|cr)?$/);
  if (!match) return 0;
  const num = parseFloat(match[1]);
  if (isNaN(num)) return 0;
  const unit = match[2] || '';
  if (unit === 'k') return num * 1000;
  if (unit === 'l') return num * 100000;
  if (unit === 'cr') return num * 10000000;
  return num;
};

// Format a salary for display only — never used for validation.
// Small values (e.g. 800) stay exact; INR uses K/L/Cr and other currencies use K/M.
const formatSalary = (value: string, currencyCode: string = DEFAULT_CURRENCY_CODE): string => {
  const num = parseSalaryNumber(value);
  if (num <= 0) return value;
  if (normalizeCurrencyCode(currencyCode) === 'INR') {
    if (num >= 10000000) return `${(num / 10000000).toFixed(num % 10000000 === 0 ? 0 : 1)}Cr`;
    if (num >= 100000) return `${(num / 100000).toFixed(num % 100000 === 0 ? 0 : 1)}L`;
    if (num >= 1000) return `${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}K`;
    return `${num}`;
  }
  if (num >= 1000000) return `${(num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}K`;
  return `${num}`;
};

const getJobPay = ({ payType, minSalary, maxSalary, currency, payRate }: JobData) => {
  const min = parseSalaryNumber(minSalary);
  const max = parseSalaryNumber(maxSalary);
  const normalizedCurrency = normalizeCurrencyCode(currency);
  const currencyInfo = getCurrencyByCode(normalizedCurrency);
  const prefix = currencyInfo.symbol !== currencyInfo.code ? currencyInfo.symbol : `${currencyInfo.code} `;
  const amount = (value: string) => `${prefix}${formatSalary(value, normalizedCurrency)}`;
  if (payType === 'Exact amount' && min > 0) return { min, max: min, label: `${amount(minSalary)} ${payRate}` };
  if (payType === 'Starting amount' && min > 0) return { min, max: 0, label: `From ${amount(minSalary)} ${payRate}` };
  if (payType === 'Maximum amount' && max > 0) return { min: 0, max, label: `Up to ${amount(maxSalary)} ${payRate}` };
  if (payType === 'Range' && min > 0 && max >= min) return { min, max, label: `${amount(minSalary)} – ${amount(maxSalary)} ${payRate}` };
  return null;
};

// Snap a raw number to the nearest available dropdown option value
const JobPostingPage: React.FC<JobPostingPageProps> = ({ onNavigate, user, mode = 'manual', parsedData }) => {
  const { jobTitles: jobTitleOptions } = useJobTitles();

  // Check for edit mode data — set by Job Management edit button.
  // Parsed as JSON safely to avoid crashes on malformed data.
  const editJobRaw = localStorage.getItem('editJobData');
  const editJob = editJobRaw ? (() => { try { return JSON.parse(editJobRaw); } catch { return null; } })() : null;
  const isEditMode = !!editJob;
  const editJobId = editJob?._id || editJob?.id;
  const draftStorageKey = `job-posting-draft:${user?.email || 'unknown'}:${editJobId || 'new'}`;
  const storedDraft = (() => {
    try { return JSON.parse(localStorage.getItem(draftStorageKey) || 'null'); }
    catch { return null; }
  })();
  const jobImportId = parsedData?.jobImportId || parsedData?.salaryImportId;
  const savedImportId = storedDraft?.jobImportId || storedDraft?.salaryImportId;
  const isNewImport = !isEditMode && mode === 'parse' && Boolean(jobImportId && jobImportId !== savedImportId);
  const replaceDraftPay = isNewImport &&
    (parseSalaryNumber(parsedData.minSalary) > 0 || parseSalaryNumber(parsedData.maxSalary) > 0);
  const [currentStep, setCurrentStep] = useState(() => {
    const step = Number(storedDraft?.currentStep);
    return Number.isInteger(step) && step >= 1 && step <= 7 ? step : 1;
  });

  // Helper to extract salary values from job data
  const getSalaryMin = (job: any): string => {
    if (!job?.salary) return '';
    if (typeof job.salary === 'object') return String(job.salary.min || '');
    const match = String(job.salary).match(/(\d+)/);
    return match ? match[1] : '';
  };
  const getSalaryMax = (job: any): string => {
    if (!job?.salary) return '';
    if (typeof job.salary === 'object') return String(job.salary.max || '');
    const parts = String(job.salary).match(/(\d+)[^\d]+(\d+)/);
    return parts ? parts[2] : '';
  };

  const [jobData, setJobData] = useState<JobData>(() => {
    const editCurrency = editJob?.currency || (editJob?.salary && typeof editJob.salary === 'object' ? editJob.salary.currency : '');
    const initial: JobData = {
    jobTitle: editJob?.jobTitle || editJob?.title || parsedData?.jobTitle || '',
    locationType: editJob?.locationType || (() => {
      const loc = parsedData?.jobLocation || '';
      const rawJD = parsedData?.jobDescription || '';
      if (/^remote$/i.test(loc.trim()) || /\bfully\s+remote\b|\b100%\s+remote\b/i.test(rawJD)) return 'Remote';
      if (/^hybrid$/i.test(loc.trim()) || /\bwork\s+mode\s*[:\-]?\s*hybrid\b|\bhybrid\b/i.test(rawJD)) return 'Hybrid';
      return 'In person';
    })(),
    jobLocation: editJob?.location || editJob?.jobLocation || (() => {
      const loc = parsedData?.jobLocation || '';
      // Strip work mode keywords if they bled into the location string
      return loc.replace(/\s*(?:work\s+mode|work\s+type)[^\n]*/gi, '')
                .replace(/\s*(hybrid|remote|on-?site|in-?person)\s*$/gi, '')
                .trim();
    })(),
    expandCandidateSearch: false,
    experienceRange: (() => {
      const raw = editJob?.experienceRange || editJob?.experience || editJob?.experienceLevel || parsedData?.experienceRange || '';
      if (isFresherExperience(raw)) return FRESHER_EXPERIENCE;
      const snapMin = (n: number) => { const opts = [0,1,2,3,4,5,6,7,8,9,10,12,15,20]; const c = opts.reduce((a,b) => Math.abs(b-n)<Math.abs(a-n)?b:a); return `${c} year${c!==1?'s':''}`; };
      const snapMax = (n: number) => { const opts = [1,2,3,4,5,6,7,8,9,10,12,15,20,25]; const c = opts.reduce((a,b) => Math.abs(b-n)<Math.abs(a-n)?b:a); return `${c} year${c!==1?'s':''}`; };
      const normalize = (val: string) => {
        const m = val.match(/(\d+)\s*(?:years?|yrs?)?\s*(?:[-\u2013\u2014]|to)\s*(\d+)/i);
        if (m) return `${snapMin(parseInt(m[1]))} - ${snapMax(parseInt(m[2]))}`;
        const s = val.match(/(\d+)/);
        if (s) { const n = parseInt(s[1]); return `${snapMin(n)} - ${snapMax(Math.min(n+2,25))}`; }
        return '';
      };
      // Only use raw if it actually contains year numbers (not garbage text)
      if (raw && /\d+\s*(?:years?|yrs?)?\s*(?:[-\u2013\u2014]|to)\s*\d+|\d+\+?\s*(?:years?|yrs?)/i.test(raw)) return normalize(raw);
      // Fallback: parse directly from JD text
      if (parsedData?.jobDescription) {
        const jd = parsedData.jobDescription;
        const labelMatch = jd.match(/experience\s+required\s*[:\-]?\s*([\d][\d\s\-\u2013\u2014to]*(?:years?|yrs?))/i);
        if (labelMatch) return normalize(labelMatch[1]);
        const rangeMatch = jd.match(/(\d+)\s*[-\u2013\u2014]\s*(\d+)\s*(?:years?|yrs?)\s*(?:of\s+)?(?:experience|exp)/i);
        if (rangeMatch) return normalize(rangeMatch[0]);
        if (mentionsFresherEligibility(jd)) return FRESHER_EXPERIENCE;
      }
      return '';
    })(),
    country: (() => {
      // 1. Direct field from API
      const direct = editJob?.country || editJob?.jobCountry || editJob?.countryName || parsedData?.country || '';
      if (direct.trim()) return direct.trim();
      // 2. Fallback: derive from location string for old jobs saved without country
      if (isEditMode) {
        const loc = (editJob?.location || editJob?.jobLocation || '').toLowerCase();
        if (loc && !/^(remote|hybrid|on-site)$/.test(loc.trim())) {
          // India cities
          const indiaKeywords = ['india','mumbai','delhi','bangalore','bengaluru','chennai','hyderabad','kolkata','pune','ahmedabad','noida','gurgaon','gurugram','kochi','coimbatore','madurai','salem','trichy','tiruchirappalli','vellore','erode','surat','jaipur','lucknow','nagpur','indore','bhopal','visakhapatnam','patna','vadodara','chandigarh','mysore','mangalore','bhubaneswar','dehradun','pondicherry','puducherry'];
          if (indiaKeywords.some(k => loc.includes(k))) return 'India';
          // UAE
          if (loc.includes('dubai') || loc.includes('abu dhabi') || loc.includes('sharjah') || loc.includes('uae') || loc.includes('united arab')) return 'United Arab Emirates';
          // Other common
          if (loc.includes('singapore')) return 'Singapore';
          if (loc.includes('london') || loc.includes('manchester') || loc.includes('birmingham') || loc.includes('uk') || loc.includes('united kingdom')) return 'United Kingdom';
          if (loc.includes('new york') || loc.includes('san francisco') || loc.includes('chicago') || loc.includes('usa') || loc.includes('united states')) return 'United States';
          if (loc.includes('toronto') || loc.includes('vancouver') || loc.includes('canada')) return 'Canada';
          if (loc.includes('sydney') || loc.includes('melbourne') || loc.includes('australia')) return 'Australia';
          if (loc.includes('kuala lumpur') || loc.includes('malaysia')) return 'Malaysia';
          if (loc.includes('riyadh') || loc.includes('jeddah') || loc.includes('saudi')) return 'Saudi Arabia';
          if (loc.includes('doha') || loc.includes('qatar')) return 'Qatar';
          if (loc.includes('muscat') || loc.includes('oman')) return 'Oman';
          if (loc.includes('kuwait')) return 'Kuwait';
          if (loc.includes('bahrain')) return 'Bahrain';
        }
      }
      return '';
    })(),
    language: (() => {
      const lang = editJob?.language || editJob?.languages;
      if (lang) {
        if (Array.isArray(lang)) return lang;
        if (typeof lang === 'string' && lang.trim()) return lang.split(',').map((l: string) => l.trim()).filter(Boolean);
      }
      // Auto-parse from JD/parsedData
      if (parsedData?.jobDescription || parsedData?.requirements) {
        const text = ((parsedData.jobDescription || '') + ' ' + (Array.isArray(parsedData.requirements) ? parsedData.requirements.join(' ') : parsedData.requirements || '')).toLowerCase();
        const langMap: Record<string, string> = {
          // Indian
          english: 'English', hindi: 'Hindi', tamil: 'Tamil', telugu: 'Telugu',
          kannada: 'Kannada', malayalam: 'Malayalam', marathi: 'Marathi',
          bengali: 'Bengali', gujarati: 'Gujarati', punjabi: 'Punjabi',
          urdu: 'Urdu', odia: 'Odia', assamese: 'Assamese', konkani: 'Konkani',
          // Middle East / GCC
          arabic: 'Arabic',
          // European
          french: 'French', german: 'German', spanish: 'Spanish', portuguese: 'Portuguese',
          italian: 'Italian', dutch: 'Dutch', russian: 'Russian', turkish: 'Turkish',
          // Asia-Pacific
          mandarin: 'Mandarin', chinese: 'Chinese', japanese: 'Japanese', korean: 'Korean',
          malay: 'Malay', indonesian: 'Indonesian', tagalog: 'Tagalog', vietnamese: 'Vietnamese',
          thai: 'Thai', sinhala: 'Sinhala', nepali: 'Nepali',
        };
        return Object.entries(langMap)
          .filter(([key]) => new RegExp(`\\b${key}\\b`).test(text))
          .map(([, val]) => val);
      }
      return [];
    })(),
    jobCategory: editJob?.jobCategory || editJob?.category || parsedData?.jobCategory || '',
    priority: editJob?.priority || parsedData?.priority || 'Medium',
    clientName: editJob?.clientName || parsedData?.clientName || '',
    jobCode: editJob?.jobCode || `JOB-${Date.now()}`,
    reportingManager: editJob?.reportingManager || parsedData?.reportingManager || '',
    noticePeriod: parsedData?.noticePeriod || '',
    urgentNote: editJob?.urgentNote || '',
    nationalityRestriction: editJob?.nationalityRestriction || parsedData?.nationalityRestriction || '',
    hiringTimeline: '',
    numberOfPeople: Number(editJob?.postingDetails?.numberOfPeople || 0),
    workAuth: editJob?.workAuth || parsedData?.workAuth || [],
    jobType: editJob?.type ? (Array.isArray(editJob.type) ? editJob.type : [editJob.type]) :
             editJob?.jobType ? (Array.isArray(editJob.jobType) ? editJob.jobType : [editJob.jobType]) :
             parsedData?.jobType && Array.isArray(parsedData.jobType) ? parsedData.jobType :
             parsedData?.jobType ? [parsedData.jobType] : [],
    payType: (() => {
      if (editJob?.payType) return editJob.payType;
      // If parser explicitly flagged payType (e.g. 'Maximum amount' for "up to X LPA")
      if (parsedData?.payType) return parsedData.payType;
      // If only maxSalary is set (no minSalary), treat as 'Maximum amount'
      if ((!parsedData?.minSalary || parseInt(parsedData.minSalary) === 0) && parsedData?.maxSalary && parseInt(parsedData.maxSalary) > 0) return 'Maximum amount';
      return 'Range';
    })(),
    minSalary: getSalaryMin(editJob) || (parsedData?.minSalary && parseInt(parsedData.minSalary) > 0 ? parsedData.minSalary : ''),
    maxSalary: getSalaryMax(editJob) || (parsedData?.maxSalary && parseInt(parsedData.maxSalary) > 0 ? parsedData.maxSalary : ''),
    payRate: editJob?.salary?.period === 'monthly' ? 'per month' : editJob?.salary?.period === 'hourly' ? 'per hour' : parsedData?.payRate || 'per year',
    currency: normalizeCurrencyCode(editCurrency || parsedData?.currency, DEFAULT_CURRENCY_CODE),
    benefits: editJob?.benefits || parsedData?.benefits || [],
    jobDescription: (() => {
      const stripHtml = (html: string) =>
        html
          .replace(/<[^>]*>/g, ' ')
          .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
          .replace(/\s{2,}/g, ' ')
          .trim();
      const raw = editJob?.jobDescription || editJob?.description || '';
      if (raw) return stripHtml(raw);
      return parsedData?.jobDescription?.trim() || '';
    })(),
    responsibilities: editJob?.responsibilities
      ? (Array.isArray(editJob.responsibilities) ? editJob.responsibilities : editJob.responsibilities.split('\n').filter(Boolean))
      : parsedData?.responsibilities || [],
    requirements: editJob?.requirements
      ? (Array.isArray(editJob.requirements) ? editJob.requirements : editJob.requirements.split('\n').filter(Boolean))
      : parsedData?.requirements || [],
    skills: editJob?.skills || parsedData?.skills || [],
    goodToHaveSkills: parsedData?.goodToHaveSkills || [],
    educationLevel: editJob?.educationLevel || parsedData?.educationLevel || "Bachelor's degree",
    certifications: [],
    companyName: isEditMode ? (editJob?.company || editJob?.companyName || '') : (user?.companyName || user?.company || ''),
    companyLogo: editJob?.companyLogo || '',
    companyId: '',
    companyTagline: editJob?.companyTagline || editJob?.tagline || parsedData?.tagline || parsedData?.companyTagline || (() => { try { const u = JSON.parse(localStorage.getItem('user') || '{}'); return u.tagline || ''; } catch { return ''; } })() || (user?.tagline || ''),
    jobHeaderImage: editJob?.jobHeaderImage || ''
    };
    const merged: JobData = {
      ...initial,
      ...(editJob?.postingDetails && typeof editJob.postingDetails === 'object' ? editJob.postingDetails : {}),
      ...(storedDraft?.jobData && typeof storedDraft.jobData === 'object' ? storedDraft.jobData : {}),
      numberOfPeople: Number(storedDraft?.jobData?.numberOfPeople ?? initial.numberOfPeople) || 0,
      ...(isNewImport && {
        importedDescription: true,
        jobTitle: initial.jobTitle,
        jobDescription: initial.jobDescription,
        responsibilities: initial.responsibilities,
        requirements: initial.requirements,
        experienceRange: initial.experienceRange,
        experienceSelection: undefined,
        workAuth: initial.workAuth,
        nationalityRestriction: initial.nationalityRestriction,
        skills: initial.skills,
        goodToHaveSkills: initial.goodToHaveSkills,
        currency: initial.currency,
        ...(parsedData?.educationLevel && { educationLevel: initial.educationLevel }),
      }),
      ...(replaceDraftPay && {
        payType: initial.payType,
        minSalary: initial.minSalary,
        maxSalary: initial.maxSalary,
        currency: initial.currency,
        payRate: initial.payRate,
      }),
    };
    if (isEditMode && editCurrency && !storedDraft?.jobData?.currency) {
      merged.currency = normalizeCurrencyCode(editCurrency, DEFAULT_CURRENCY_CODE);
    } else {
      merged.currency = normalizeCurrencyCode(merged.currency, DEFAULT_CURRENCY_CODE);
    }
    return merged;
  });
  const hasImportedDescription = Boolean(jobData.importedDescription || parsedData?.jobDescription || savedImportId);

  const [showScreening, setShowScreening] = useState(false);
  const [screeningQuestions, setScreeningQuestions] = useState<ScreeningQuestion[]>(editJob?.postingDetails?.screeningQuestions || []);
  const [notification, setNotification] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
    isVisible: boolean;
  }>({ type: 'success', message: '', isVisible: false });

  // AI Suggestions state
  const [skillSuggestions, setSkillSuggestions] = useState<string[]>([]);
  const [locationSuggestions, setLocationSuggestions] = useState<string[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [showSkillSuggestions, setShowSkillSuggestions] = useState(false);
  const [showCountrySuggestions, setShowCountrySuggestions] = useState(false);
  const [countrySuggestions, setCountrySuggestions] = useState<string[]>([]);
  const [showLocationSuggestions, setShowLocationSuggestions] = useState(false);
  const [isGeneratingDescription, setIsGeneratingDescription] = useState(false);
  const [jdTab, setJdTab] = useState<'edit' | 'preview'>('preview');
  const [isLoadingLocations, setIsLoadingLocations] = useState(false);
  const [isLoadingSkills, setIsLoadingSkills] = useState(false);
  const [skillInput, setSkillInput] = useState('');
  const [aiSuggestedSkills, setAiSuggestedSkills] = useState<string[]>([]);
  const [catOpen, setCatOpen] = useState(false);
  const [catInput, setCatInput] = useState(jobData?.jobCategory || '');
  const [natOpen, setNatOpen] = useState(false);
  const [natInput, setNatInput] = useState(jobData?.nationalityRestriction || '');
  const [langInput, setLangInput] = useState('');

  const [salaryModified, setSalaryModified] = useState(() => {
    if (replaceDraftPay) return true;
    if (typeof storedDraft?.salaryModified === 'boolean') return storedDraft.salaryModified;
    return parseSalaryNumber(jobData.minSalary) > 0 || parseSalaryNumber(jobData.maxSalary) > 0;
  });
  const jobPay = salaryModified ? getJobPay(jobData) : null;
  const [salaryFocused, setSalaryFocused] = useState<'min' | 'max' | null>(null);

  const [showBannerPicker, setShowBannerPicker] = useState(false);
  const [failedPreviewBanner, setFailedPreviewBanner] = useState<string | null>(null);
  const [bannerType, setBannerType] = useState<'default' | 'uploaded'>(() => {
    if (!editJob?.jobHeaderImage) return 'default';
    if (editJob.jobHeaderImage.startsWith('https://images.unsplash.com')) return 'default';
    return 'uploaded';
  });

  const handleDefaultBannerSelect = (url: string) => {
    updateJobData('jobHeaderImage', url);
    setBannerType('default');
    // Picker stays open so user sees the selection highlighted; Done button closes it
  };

  const handleUploadedBanner = (url: string) => {
    updateJobData('jobHeaderImage', url);
    setBannerType('uploaded');
    // Keep picker open so user can see the uploaded result; they close it manually
  };

  const handleUploadRemove = () => {
    const defaultBanner = getCategoryBanner(jobData.jobCategory) || 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800&h=400&fit=crop';
    updateJobData('jobHeaderImage', defaultBanner);
    setBannerType('default');
  };

  const cityCountryMap: Record<string, string> = {
    'Mumbai': 'India', 'Delhi': 'India', 'New Delhi': 'India', 'Bangalore': 'India',
    'Bengaluru': 'India', 'Chennai': 'India', 'Hyderabad': 'India', 'Kolkata': 'India',
    'Pune': 'India', 'Ahmedabad': 'India', 'Surat': 'India', 'Jaipur': 'India',
    'Lucknow': 'India', 'Kanpur': 'India', 'Nagpur': 'India', 'Indore': 'India',
    'Thane': 'India', 'Bhopal': 'India', 'Visakhapatnam': 'India', 'Patna': 'India',
    'Vadodara': 'India', 'Ghaziabad': 'India', 'Ludhiana': 'India', 'Agra': 'India',
    'Nashik': 'India', 'Faridabad': 'India', 'Meerut': 'India', 'Rajkot': 'India',
    'Varanasi': 'India', 'Srinagar': 'India', 'Aurangabad': 'India', 'Dhanbad': 'India',
    'Amritsar': 'India', 'Navi Mumbai': 'India', 'Allahabad': 'India', 'Ranchi': 'India',
    'Howrah': 'India', 'Coimbatore': 'India', 'Jabalpur': 'India', 'Gwalior': 'India',
    'Vijayawada': 'India', 'Jodhpur': 'India', 'Madurai': 'India', 'Raipur': 'India',
    'Kota': 'India', 'Guwahati': 'India', 'Chandigarh': 'India', 'Mysore': 'India',
    'Gurgaon': 'India', 'Noida': 'India', 'Kochi': 'India', 'Dehradun': 'India',
    'Bhubaneswar': 'India', 'Mangalore': 'India', 'Erode': 'India', 'Trichy': 'India',
    'Tiruchirappalli': 'India', 'Salem': 'India', 'Tirunelveli': 'India', 'Vellore': 'India',
    'Pondicherry': 'India', 'Puducherry': 'India', 'Kolhapur': 'India', 'Nanded': 'India',
    'Solapur': 'India', 'Hubli': 'India', 'Dharwad': 'India',
    'New York': 'United States', 'Los Angeles': 'United States', 'Chicago': 'United States',
    'Houston': 'United States', 'Phoenix': 'United States', 'San Francisco': 'United States',
    'Seattle': 'United States', 'Denver': 'United States', 'Boston': 'United States',
    'Atlanta': 'United States', 'Miami': 'United States', 'Dallas': 'United States',
    'Austin': 'United States', 'San Jose': 'United States', 'Las Vegas': 'United States',
    'London': 'United Kingdom', 'Manchester': 'United Kingdom', 'Birmingham': 'United Kingdom',
    'Toronto': 'Canada', 'Vancouver': 'Canada', 'Montreal': 'Canada',
    'Sydney': 'Australia', 'Melbourne': 'Australia', 'Brisbane': 'Australia',
    'Singapore': 'Singapore', 'Dubai': 'United Arab Emirates',
    'Berlin': 'Germany', 'Munich': 'Germany', 'Frankfurt': 'Germany',
    'Paris': 'France', 'Madrid': 'Spain', 'Barcelona': 'Spain',
    'Rome': 'Italy', 'Milan': 'Italy', 'Amsterdam': 'Netherlands',
    'Tokyo': 'Japan', 'Seoul': 'South Korea', 'Beijing': 'China', 'Shanghai': 'China',
    'Kuala Lumpur': 'Malaysia', 'Jakarta': 'Indonesia',
  };

  const getCountryFromCity = (city: string): string => {
    if (!city || /^(remote|hybrid|on-site)$/i.test(city.trim())) return '';
    const exact = cityCountryMap[city];
    if (exact) return exact;
    const lower = city.toLowerCase();
    for (const [c, country] of Object.entries(cityCountryMap)) {
      if (c.toLowerCase() === lower || lower.includes(c.toLowerCase())) return country;
    }
    return '';
  };

  const jobDataRef = React.useRef(jobData);
  useEffect(() => { jobDataRef.current = jobData; }, [jobData]);

  const [autoSaveStatus, setAutoSaveStatus] = useState<'saving' | 'saved' | 'error'>('saved');
  const autoSaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveRequest = React.useRef<Promise<void> | null>(null);
  const autoSaveMounted = React.useRef(false);
  const discardDraft = React.useRef(false);
  const draftStorageKeyRef = React.useRef(draftStorageKey);
  draftStorageKeyRef.current = draftStorageKey;
  const isEditModeRef = React.useRef(isEditMode);
  isEditModeRef.current = isEditMode;
  const modeRef = React.useRef(mode);
  modeRef.current = mode;

  // Discard unfinished Manual Creation drafts when leaving the job posting route,
  // while keeping localStorage intact across in-page browser refreshes.
  useEffect(() => {
    return () => {
      if (!isEditModeRef.current && modeRef.current === 'manual') {
        discardDraft.current = true;
        try {
          localStorage.removeItem(draftStorageKeyRef.current);
        } catch { /* Ignore storage errors during cleanup. */ }
      }
    };
  }, []);

  // Keep every form field and the current step locally so a browser refresh
  // restores an in-progress post or edit instead of reverting to old values.
  useEffect(() => {
    if (discardDraft.current) return;
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify({
        editJobId: editJobId || null,
        jobData,
        currentStep,
        salaryModified,
        jobImportId: jobImportId || savedImportId,
        updatedAt: Date.now(),
      }));
    } catch { /* Keep editing if storage is unavailable or full. */ }
  }, [draftStorageKey, editJobId, jobData, currentStep, salaryModified, jobImportId, savedImportId]);

  // Existing jobs are also saved to the API automatically after the user
  // pauses editing. New jobs remain drafts until the user chooses Post Job.
  useEffect(() => {
    if (!isEditMode || !editJobId) return;
    if (!autoSaveMounted.current) {
      autoSaveMounted.current = true;
      return;
    }
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);

    // Do not send temporarily incomplete required fields while the user edits.
    if (!jobData.jobTitle.trim() || !jobData.companyName.trim() || !jobData.jobLocation.trim() || !jobData.jobDescription.trim()) {
      setAutoSaveStatus('saved');
      return;
    }

    setAutoSaveStatus('saving');
    autoSaveTimer.current = setTimeout(() => {
      if (!Number.isSafeInteger(jobData.numberOfPeople) || jobData.numberOfPeople < 0) {
        setAutoSaveStatus('error');
        return;
      }
      const workSetting = /^remote$/i.test(jobData.locationType) ? 'Remote'
        : /^hybrid$/i.test(jobData.locationType) ? 'Hybrid' : 'On-site';
      const languages = Array.isArray(jobData.language) ? jobData.language : jobData.language ? [jobData.language] : [];
      const payload = {
        jobTitle: jobData.jobTitle.trim(),
        company: jobData.companyName.trim(),
        companyLogo: jobData.companyLogo || '',
        companyTagline: jobData.companyTagline || '',
        companyId: jobData.companyId || undefined,
        location: jobData.jobLocation.trim(),
        locationType: jobData.locationType || '',
        workSetting,
        jobType: jobData.jobType[0] || 'Full-time',
        description: jobData.jobDescription,
        requirements: jobData.requirements.filter(Boolean).join('\n'),
        responsibilities: jobData.responsibilities.filter(Boolean).join('\n'),
        skills: jobData.skills,
        goodToHaveSkills: jobData.goodToHaveSkills,
        salaryMin: parseSalaryNumber(jobData.minSalary),
        salaryMax: jobData.payType === 'Exact amount' ? parseSalaryNumber(jobData.minSalary) : parseSalaryNumber(jobData.maxSalary),
        currency: normalizeCurrencyCode(jobData.currency),
        payRate: jobData.payRate,
        payType: jobData.payType,
        jobCategory: jobData.jobCategory,
        experienceRange: jobData.experienceRange,
        languages,
        country: jobData.country,
        urgentNote: jobData.urgentNote,
        nationalityRestriction: jobData.nationalityRestriction,
        jobHeaderImage: jobData.jobHeaderImage,
        postingDetails: {
          ...jobData,
          currency: normalizeCurrencyCode(jobData.currency),
        },
      };

      autoSaveRequest.current = apiFetch(`${API_ENDPOINTS.JOBS}/${editJobId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).then(response => {
          setAutoSaveStatus(response.ok ? 'saved' : 'error');
        }).catch(() => {
          setAutoSaveStatus('error');
        });
    }, 700);

    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, [jobData, isEditMode, editJobId]);

  const updateJobData = (field: keyof JobData, value: any) => {
    const next = { ...jobDataRef.current, [field]: value };
    jobDataRef.current = next;
    setJobData(next);
    if (!discardDraft.current) {
      try {
        localStorage.setItem(draftStorageKey, JSON.stringify({
          editJobId: editJobId || null,
          jobData: next,
          currentStep,
          salaryModified,
          jobImportId: jobImportId || savedImportId,
          updatedAt: Date.now(),
        }));
      } catch { /* Keep editing if storage is unavailable or full. */ }
    }
  };
  useEffect(() => {
    const fetchCompanyLogo = async () => {
      if (parsedData?.companyName && !jobData.companyLogo) {
        try {
          const response = await fetch(`${API_ENDPOINTS.BASE_URL}/companies?search=${encodeURIComponent(parsedData.companyName)}`);
          if (response.ok) {
            const data = await response.json();
            const companies = Array.isArray(data) ? data : (data.companies || data.data || []);
            
            const matchedCompany = companies.find((company: any) => 
              (company.name || company.companyName || '').toLowerCase().includes(parsedData.companyName.toLowerCase()) ||
              parsedData.companyName.toLowerCase().includes((company.name || company.companyName || '').toLowerCase())
            );
            
            if (matchedCompany) {
              const name = matchedCompany.name || matchedCompany.companyName || '';
              updateJobData('companyLogo', getCompanyLogo(name) || matchedCompany.logo || matchedCompany.logoUrl || matchedCompany.imageUrl || matchedCompany.image || '');
              return;
            }
          }
        } catch (error) {
          console.error('Error fetching company logo:', error);
        }
        
        const logo = getCompanyLogo(parsedData.companyName);
        if (logo) updateJobData('companyLogo', logo);
      }
    };
    
    fetchCompanyLogo();
  }, [parsedData]);

  // Prefill the employer's company name from their profile so the JD and the
  // "Company for this job" field always use the real company (not "Your Company")
  useEffect(() => {
    const prefillCompany = async () => {
      if (isEditMode) return;
      if (jobData.companyName) return;
      const email = user?.email || (() => { try { return JSON.parse(localStorage.getItem('user') || '{}').email; } catch { return ''; } })();
      if (!email) return;

      const applyCompany = (company: string, profile?: any) => {
        if (!company) return;
        updateJobData('companyName', company);
        if (!jobData.companyLogo) {
          const logo = profile?.companyLogo || profile?.logo || getCompanyLogo(company) || '';
          if (logo) updateJobData('companyLogo', logo);
        }
        if (!jobData.companyTagline) {
          const tagline = profile?.tagline || profile?.companyTagline || '';
          if (tagline) updateJobData('companyTagline', tagline);
        }
      };

      try {
        const { apiFetch } = await import('../api/apiFetch');

        // 1. Full user record — the source of truth for the company name
        //    (set at employer registration, e.g. /api/users/by-email/:email)
        try {
          const ures = await apiFetch(`${API_ENDPOINTS.BASE_URL}/users/by-email/${encodeURIComponent(email)}`);
          if (ures.ok) {
            const u = await ures.json();
            const uname = u?.companyName || u?.company || '';
            if (uname) { applyCompany(uname, u); return; }
          }
        } catch (error) {
          console.warn('User record fetch failed:', error);
        }

        // 2. Profile record
        const res = await apiFetch(`${API_ENDPOINTS.BASE_URL}/profile/${encodeURIComponent(email)}`);
        if (res.ok) {
          const profile = await res.json();
          const name = profile?.companyName || profile?.company || profile?.employerCompany || '';
          if (name) applyCompany(name, profile);
        }
      } catch (error) {
        console.warn('Company prefill failed:', error);
      }
    };
    prefillCompany();
  }, [isEditMode]);

  // Auto-fill country from parsed location on mount
  useEffect(() => {
    if (mode === 'parse' && parsedData?.jobLocation && !parsedData?.country) {
      const country = getCountryFromCity(parsedData.jobLocation);
      if (country) updateJobData('country', country);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedData]);

  // Clear [object Object] on mount
  useEffect(() => {
    if (jobData.jobDescription === '[object Object]' || jobData.jobDescription === 'undefined') {
      updateJobData('jobDescription', '');
    }
    // In parse mode, clear only garbage values — real JD will be regenerated at step 6
    if (mode === 'parse' && (jobData.jobDescription === '[object Object]' || jobData.jobDescription === 'undefined')) {
      updateJobData('jobDescription', '');
    }
  }, []);

  // Track the job title that was last used to generate the JD
  const prevJobTitleRef = React.useRef(jobData.jobTitle);
  const lastGeneratedTitleRef = React.useRef(jobData.jobTitle);
  const titleChangedRef = React.useRef(false);

  useEffect(() => {
    const prev = prevJobTitleRef.current;
    prevJobTitleRef.current = jobData.jobTitle;
    if (jobData.jobTitle && jobData.jobTitle !== prev) {
      if (hasImportedDescription) {
        fetchAISkillsForTitle(jobData.jobTitle);
        return;
      }
      titleChangedRef.current = true;
      // Always immediately update skills + education for the new title
      const { skills: newSkills, education: newEducation } = getJobTitleDefaults(jobData.jobTitle);
      setJobData(p => ({
        ...p,
        skills: newSkills,
        educationLevel: newEducation,
        // Also clear JD/resp/req so they regenerate fresh at step 6
        jobDescription: '',
        responsibilities: [],
        requirements: [],
      }));
      // Fetch AI skill suggestions for the new title
      fetchAISkillsForTitle(jobData.jobTitle);
      if (currentStep === 6) {
        titleChangedRef.current = false;
        lastGeneratedTitleRef.current = jobData.jobTitle;
        setTimeout(() => generateJobDescription(jobData.jobTitle, true), 300);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobData.jobTitle]);

  // When navigating TO step 6, regenerate if title changed since last generation
  useEffect(() => {
    if (!hasImportedDescription && currentStep === 6 && titleChangedRef.current && jobData.jobTitle) {
      titleChangedRef.current = false;
      lastGeneratedTitleRef.current = jobData.jobTitle;
      // Clear stale content immediately before generating for new title
      setJobData(prev => ({ ...prev, jobDescription: '', responsibilities: [], requirements: [] }));
      setTimeout(() => generateJobDescription(jobData.jobTitle, true), 300);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep]);

  // Set default banner image when job category changes, only if no user-uploaded banner exists
  useEffect(() => {
    if (jobData.jobCategory) {
      const hasUserUploadedBanner = jobData.jobHeaderImage && !jobData.jobHeaderImage.startsWith('https://images.unsplash.com');
      if (!hasUserUploadedBanner) {
        const defaultBanner = getCategoryBanner(jobData.jobCategory);
        if (defaultBanner) {
          updateJobData('jobHeaderImage', defaultBanner);
        }
      }
    }
  }, [jobData.jobCategory]);

  // Load countries on component mount
  useEffect(() => {
    const fetchCountries = async () => {
      try {
        const response = await fetch(`${API_ENDPOINTS.BASE_URL}/locations/countries`);
        const data = await response.json();
        setCountries(data.countries || []);
      } catch (error) {
        setCountries(['India', 'United States', 'United Kingdom', 'Canada', 'Australia']);
      }
    };
    fetchCountries();
  }, []);

  const handleLocationChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    updateJobData('jobLocation', value);
    
    if (value.length >= 1) {
      setIsLoadingLocations(true);
      
      try {
        const response = await fetch(`${API_ENDPOINTS.BASE_URL}/locations/search/${encodeURIComponent(value)}`);
        const data = await response.json();
        
        if (data.locations && data.locations.length > 0) {
          setLocationSuggestions(data.locations);
          setShowLocationSuggestions(true);
        } else {
          const fallbackLocations = getFallbackLocations(value);
          setLocationSuggestions(fallbackLocations);
          setShowLocationSuggestions(fallbackLocations.length > 0);
        }
      } catch (error) {
        const fallbackLocations = getFallbackLocations(value);
        setLocationSuggestions(fallbackLocations);
        setShowLocationSuggestions(fallbackLocations.length > 0);
      } finally {
        setIsLoadingLocations(false);
      }
    } else {
      setShowLocationSuggestions(false);
      setLocationSuggestions([]);
    }
  };

  const handleLocationBlur = async (value: string) => {
    setTimeout(async () => {
      setShowLocationSuggestions(false);
      // In edit mode, never auto-overwrite country from location blur
      if (isEditMode) return;
      if (value && !/^(remote|hybrid|on-site)$/i.test(value.trim())) {
        setJobData(prev => {
          if (prev.country) return prev;
          const local = getCountryFromCity(value);
          if (local) return { ...prev, country: local };
          fetch(`${API_ENDPOINTS.BASE_URL}/locations/city-country/${encodeURIComponent(value)}`)
            .then(res => res.json())
            .then(data => { if (data.country) updateJobData('country', data.country); })
            .catch(() => {});
          return prev;
        });
      }
    }, 150);
  };

  const getFallbackLocations = (input: string) => {
    const key = input.toLowerCase();
    const allLocations = [
      'Mumbai', 'Delhi', 'Bangalore', 'Chennai', 'Hyderabad', 'Kolkata', 'Pune', 'Ahmedabad',
      'Surat', 'Jaipur', 'Lucknow', 'Kanpur', 'Nagpur', 'Indore', 'Thane', 'Bhopal',
      'Visakhapatnam', 'Patna', 'Vadodara', 'Ghaziabad', 'Ludhiana', 'Agra', 'Nashik',
      'Faridabad', 'Meerut', 'Rajkot', 'Varanasi', 'Srinagar', 'Aurangabad', 'Dhanbad',
      'Amritsar', 'Navi Mumbai', 'Allahabad', 'Ranchi', 'Howrah', 'Coimbatore', 'Jabalpur',
      'Gwalior', 'Vijayawada', 'Jodhpur', 'Madurai', 'Raipur', 'Kota', 'Guwahati',
      'Chandigarh', 'Solapur', 'Hubli-Dharwad', 'Bareilly', 'Moradabad', 'Mysore',
      'Gurgaon', 'Aligarh', 'Jalandhar', 'Tiruchirappalli', 'Bhubaneswar', 'Salem',
      'Warangal', 'Guntur', 'Bhiwandi', 'Saharanpur', 'Gorakhpur', 'Bikaner', 'Amravati',
      'Noida', 'Jamshedpur', 'Bhilai', 'Cuttack', 'Firozabad', 'Kochi', 'Nellore',
      'Bhavnagar', 'Dehradun', 'Durgapur', 'Asansol', 'Rourkela', 'Nanded', 'Kolhapur',
      'Ajmer', 'Akola', 'Gulbarga', 'Jamnagar', 'Ujjain', 'Loni', 'Siliguri', 'Jhansi',
      'Ulhasnagar', 'Jammu', 'Mangalore', 'Erode', 'Belgaum', 'Ambattur', 'Tirunelveli',
      'Malegaon', 'Gaya', 'Jalgaon', 'Udaipur', 'Maheshtala', 'Davanagere', 'Kozhikode',
      'Kurnool', 'Rajahmundry', 'Bokaro', 'South Dumdum', 'Bellary', 'Patiala', 'Gopalpur',
      'Agartala', 'Bhagalpur', 'Muzaffarnagar', 'Bhatpara', 'Panihati', 'Latur', 'Dhule',
      'Rohtak', 'Korba', 'Bhilwara', 'Berhampur', 'Muzaffarpur', 'Ahmednagar', 'Mathura',
      'Kollam', 'Avadi', 'Kadapa', 'Kamarhati', 'Sambalpur', 'Bilaspur', 'Shahjahanpur',
      'Satara', 'Bijapur', 'Rampur', 'Shivamogga', 'Chandrapur', 'Junagadh', 'Thrissur',
      'Alwar', 'Bardhaman', 'Kulti', 'Kakinada', 'Nizamabad', 'Parbhani', 'Tumkur',
      'Khammam', 'Ozhukarai', 'Bihar Sharif', 'Panipat', 'Darbhanga', 'Bally', 'Aizawl',
      'Dewas', 'Ichalkaranji', 'Karnal', 'Bathinda', 'Jalna', 'Eluru', 'Baranagar',
      'Purnia', 'Satna', 'Mau', 'Sonipat', 'Farrukhabad', 'Sagar', 'Durg', 'Imphal',
      'Ratlam', 'Hapur', 'Arrah', 'Anantapur', 'Karimnagar', 'Etawah', 'Ambernath',
      'North Dumdum', 'Bharatpur', 'Begusarai', 'New Delhi', 'Gandhidham', 'Tiruvottiyur',
      'Puducherry', 'Sikar', 'Thoothukudi', 'Rewa', 'Mirzapur', 'Raichur', 'Pali',
      'Ramagundam', 'Silchar', 'Orai', 'Tenali', 'Jorhat', 'Karaikudi', 'Kishanganj',
      'Surendranagar', 'Remote', 'Work from Home', 'Pan India', 'India'
    ];
    
    return allLocations.filter(location => 
      location.toLowerCase().includes(key)
    ).slice(0, 10);
  };



  // AI-powered skill suggestions
  const handleSkillInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSkillInput(value);
    
    if (value.length >= 1) {
      setIsLoadingSkills(true);
      
      try {
        // First try to get skills from backend skills.json
        const response = await fetch(`${API_ENDPOINTS.SKILLS}?q=${encodeURIComponent(value)}`);
        const data = await response.json();
        console.log('Skills API response:', data);
        
        if (data.skills && data.skills.length > 0) {
          setSkillSuggestions(data.skills);
          setShowSkillSuggestions(true);
        } else {
          // Use fallback skills if API doesn't return results
          const fallbackSkills = getFallbackSkills(value);
          setSkillSuggestions(fallbackSkills);
          setShowSkillSuggestions(fallbackSkills.length > 0);
        }
      } catch (error) {
        console.error('Skill suggestions failed:', error);
        // Use fallback skills if API fails
        const fallbackSkills = getFallbackSkills(value);
        setSkillSuggestions(fallbackSkills);
        setShowSkillSuggestions(fallbackSkills.length > 0);
      } finally {
        setIsLoadingSkills(false);
      }
    } else {
      setShowSkillSuggestions(false);
      setSkillSuggestions([]);
    }
  };

  const getFallbackSkills = (input: string) => {
    const key = input.toLowerCase();
    const fallbacks: { [key: string]: string[] } = {
      'py': ['Python', 'PyTorch', 'PySpark', 'Pytest', 'Pandas', 'NumPy', 'PyQt', 'Pyramid'],
      'java': ['JavaScript', 'Java', 'jQuery', 'JSON', 'JavaFX', 'Jakarta EE', 'Jackson', 'JUnit'],
      'react': ['React', 'React Native', 'Redux', 'React Router', 'React Hooks', 'React Testing Library', 'Next.js', 'Gatsby'],
      'node': ['Node.js', 'Express.js', 'npm', 'Nodemon', 'NestJS', 'Socket.io', 'Mongoose', 'Passport.js'],
      'aws': ['AWS', 'AWS Lambda', 'AWS S3', 'AWS EC2', 'AWS RDS', 'AWS CloudFormation', 'AWS ECS', 'AWS API Gateway'],
      'azure': ['Azure', 'Azure Functions', 'Azure DevOps', 'Azure SQL', 'Azure Storage', 'Azure Active Directory'],
      'sql': ['SQL', 'MySQL', 'PostgreSQL', 'SQLite', 'SQL Server', 'Oracle SQL', 'MongoDB', 'NoSQL'],
      'git': ['Git', 'GitHub', 'GitLab', 'Bitbucket', 'Version Control', 'Git Flow'],
      'docker': ['Docker', 'Docker Compose', 'Kubernetes', 'Container Orchestration', 'Docker Swarm'],
      'angular': ['Angular', 'AngularJS', 'TypeScript', 'RxJS', 'Angular CLI', 'Angular Material'],
      'vue': ['Vue.js', 'Vuex', 'Vue Router', 'Nuxt.js', 'Vue CLI', 'Vuetify'],
      'css': ['CSS', 'CSS3', 'Sass', 'SCSS', 'Less', 'Tailwind CSS', 'Bootstrap', 'Material-UI'],
      'html': ['HTML', 'HTML5', 'Semantic HTML', 'Web Standards', 'Accessibility'],
      'test': ['Testing', 'Unit Testing', 'Integration Testing', 'Jest', 'Cypress', 'Selenium', 'Test Automation'],
      'api': ['REST API', 'GraphQL', 'API Development', 'API Testing', 'Postman', 'Swagger'],
      'data': ['Data Analysis', 'Data Science', 'Machine Learning', 'Data Visualization', 'Tableau', 'Power BI'],
      'mobile': ['Mobile Development', 'iOS', 'Android', 'React Native', 'Flutter', 'Swift', 'Kotlin'],
      'design': ['UI/UX Design', 'Figma', 'Adobe XD', 'Sketch', 'Photoshop', 'Illustrator', 'Wireframing'],
      'project': ['Project Management', 'Agile', 'Scrum', 'Kanban', 'Jira', 'Trello', 'Asana'],
      'communication': ['Communication', 'Presentation', 'Public Speaking', 'Writing', 'Documentation'],
      'leadership': ['Leadership', 'Team Management', 'Mentoring', 'Strategic Planning', 'Decision Making']
    };
    
    // Check for exact matches first
    for (const [prefix, suggestions] of Object.entries(fallbacks)) {
      if (key.startsWith(prefix) || prefix.startsWith(key)) {
        return suggestions.filter(skill => skill.toLowerCase().includes(key));
      }
    }
    
    // Check for partial matches in skill names
    const allSkills = Object.values(fallbacks).flat();
    const matchingSkills = allSkills.filter(skill => 
      skill.toLowerCase().includes(key)
    );
    
    if (matchingSkills.length > 0) {
      return matchingSkills.slice(0, 8);
    }
    
    // Default popular skills if no matches
    return ['JavaScript', 'Python', 'React', 'Node.js', 'SQL', 'Git', 'AWS', 'Docker'];
  };

  // Local JD generator — no AI dependency, always works
  const generateLocalJD = (jobTitle: string, company: string, location: string, context: any): string => {
    const isFresherRole = isFresherExperience(context.experienceRange || '');
    const title = jobTitle.toLowerCase();
    const co = company || 'our company';
    const loc = location ? ` in ${location}` : '';
    const skills = Array.isArray(context?.skills) && context.skills.length > 0 ? context.skills.join(', ') : 'relevant technologies';
    const jobType = Array.isArray(context?.jobType) ? context.jobType.join('/') : (context?.jobType || 'Full-time');
    const education = Array.isArray(context?.educationLevel) ? context.educationLevel[0] : (context?.educationLevel || "Bachelor's degree");
    const salary = context?.salary ? `\n• Salary: ${context.salary}` : '';
    const benefits = Array.isArray(context?.benefits) && context.benefits.length > 0 ? context.benefits.join(', ') : 'health insurance, flexible work';

    const isTech = /developer|engineer|programmer|architect|devops|fullstack|frontend|backend|data|cloud|security|qa|tester/i.test(title);
    const isMarketing = /marketing|seo|content|social media|brand|growth|digital/i.test(title);
    const isSales = /sales|account executive|business development|bdm/i.test(title);
    const isHR = /hr|human resource|recruiter|talent|people/i.test(title);
    const isFinance = /accountant|finance|accounting|auditor|tax|payroll/i.test(title);
    const isDesign = /designer|ui|ux|graphic|creative/i.test(title);
    const isMedia = /news|journalist|reporter|anchor|producer|editor|broadcast|media|correspondent|cameraman|videographer|photographer|content creator|copywriter|writer|blogger/i.test(title);
    const isManager = /manager|lead|head|director|vp|chief/i.test(title);

    let responsibilities: string[];
    let requirements: string[];

    if (isTech) {
      responsibilities = [
        `Design, develop, and maintain high-quality ${jobTitle} solutions`,
        'Collaborate with cross-functional teams to define and implement new features',
        'Write clean, scalable, and well-documented code',
        'Conduct code reviews and ensure best practices are followed',
        `Work with technologies including: ${skills}`,
        'Troubleshoot, debug, and optimize application performance',
        'Participate in agile ceremonies and sprint planning',
      ];
      requirements = [
        `${education} in Computer Science, Engineering, or related field`,
        `3+ years of experience as a ${jobTitle}`,
        `Strong proficiency in: ${skills}`,
        'Experience with version control systems (Git)',
        'Excellent problem-solving and analytical skills',
        'Strong communication and teamwork abilities',
      ];
    } else if (isMarketing) {
      responsibilities = [
        'Plan and execute digital marketing campaigns across multiple channels',
        'Analyze campaign performance and optimize for ROI',
        'Create engaging content for social media, email, and web',
        'Conduct market research and competitor analysis',
        'Collaborate with design and sales teams',
        'Track KPIs and prepare performance reports',
      ];
      requirements = [
        `${education} in Marketing, Communications, or related field`,
        `2+ years of experience in ${jobTitle} role`,
        `Proficiency in: ${skills}`,
        'Strong analytical and creative thinking skills',
        'Excellent written and verbal communication',
      ];
    } else if (isSales) {
      responsibilities = [
        'Identify and pursue new business opportunities',
        'Build and maintain strong client relationships',
        'Meet and exceed monthly/quarterly sales targets',
        'Present products and services to prospective clients',
        'Negotiate contracts and close deals',
        'Maintain accurate records in CRM system',
      ];
      requirements = [
        `${education} in Business, Sales, or related field`,
        `2+ years of experience in ${jobTitle} role`,
        'Proven track record of meeting sales targets',
        'Excellent communication and negotiation skills',
        'Self-motivated with strong work ethic',
      ];
    } else if (isHR) {
      responsibilities = [
        'Manage end-to-end recruitment and onboarding processes',
        'Develop and implement HR policies and procedures',
        'Handle employee relations and conflict resolution',
        'Conduct performance management and appraisal cycles',
        'Ensure compliance with labor laws and regulations',
        'Drive employee engagement and retention initiatives',
      ];
      requirements = [
        `${education} in Human Resources, Psychology, or related field`,
        `3+ years of experience in ${jobTitle} role`,
        'Knowledge of employment laws and HR best practices',
        'Strong interpersonal and communication skills',
        'Experience with HRIS systems',
      ];
    } else if (isFinance) {
      responsibilities = [
        'Prepare and maintain accurate financial records and statements',
        'Process accounts payable and receivable transactions',
        'Assist with monthly, quarterly, and annual financial reporting',
        'Reconcile bank statements and general ledger accounts',
        'Support budget preparation and financial analysis',
        'Ensure compliance with accounting standards and tax regulations',
      ];
      requirements = [
        `${education} in Accounting, Finance, or related field`,
        `2+ years of experience in ${jobTitle} role`,
        `Proficiency in: ${skills}`,
        'Knowledge of GAAP and tax regulations',
        'Strong attention to detail and analytical skills',
      ];
    } else if (isDesign) {
      responsibilities = [
        'Create user-centered designs for web and mobile applications',
        'Develop wireframes, prototypes, and high-fidelity mockups',
        'Conduct user research and usability testing',
        'Collaborate with developers and product managers',
        'Maintain design systems and brand consistency',
        'Present design concepts to stakeholders',
      ];
      requirements = [
        `${education} in Design, HCI, or related field`,
        `2+ years of experience as a ${jobTitle}`,
        `Proficiency in: ${skills}`,
        'Strong portfolio demonstrating design skills',
        'Understanding of user-centered design principles',
      ];
    } else if (isMedia) {
      responsibilities = [
        `Research, write, and produce compelling ${jobTitle} content for broadcast/digital platforms`,
        'Coordinate with reporters, anchors, and camera crews to deliver timely news coverage',
        'Edit and review scripts, footage, and stories for accuracy and editorial standards',
        'Monitor breaking news and manage live coverage logistics',
        'Collaborate with editorial team to plan daily news rundowns and story lineups',
        'Ensure content meets broadcast quality, legal, and ethical standards',
      ];
      requirements = [
        `${education} in Journalism, Mass Communication, Media Studies, or related field`,
        `2+ years of experience as a ${jobTitle} in a news or media organization`,
        `Skills: ${skills}`,
        'Strong news judgment and ability to work under tight deadlines',
        'Excellent written and verbal communication skills',
        'Familiarity with broadcast/digital media production tools',
      ];
    } else {
      responsibilities = [
        'Collaborate effectively with team members and stakeholders',
        'Contribute to process improvements and operational efficiency',
        'Prepare reports and documentation as required',
        'Meet deadlines and deliver high-quality work',
        'Stay updated with industry trends and best practices',
      ];
      requirements = [
        `${education} or equivalent experience`,
        `2+ years of relevant experience${isManager ? ' with team leadership' : ''}`,
        `Skills: ${skills}`,
        'Strong communication and interpersonal skills',
        'Ability to work independently and manage priorities',
      ];
    }

    const respText = responsibilities.map(r => `- ${r}`).join('\n');
    const reqText = (isFresherRole
      ? ['Freshers welcome. No prior work experience is required.', ...requirements.filter(requirement => !/\b(?:years?|yrs?)\b/i.test(requirement))]
      : requirements
    ).map(r => `- ${r}`).join('\n');
    const benefitsText = benefits !== 'health insurance, flexible work'
      ? benefits.split(', ').map((b: string) => `- ${b}`).join('\n')
      : `- Comprehensive health, dental, and vision insurance\n- Flexible working arrangements and remote work options\n- Annual learning and development budget\n- Performance-based bonuses and incentives\n- Paid time off, public holidays, and wellness days`;

    return `Job Summary
We are looking for a ${isFresherRole ? 'motivated' : 'talented and experienced'} ${jobTitle} to join ${co}${loc}. This is a ${jobType} position offering an exciting opportunity to make a significant impact in a dynamic and collaborative environment. The ideal candidate will bring ${isFresherRole ? 'an interest in' : 'a strong background in'} ${skills}, a passion for excellence, and the ability to thrive in a fast-paced setting.

About the Company
${co} is a forward-thinking organisation committed to excellence and innovation, hiring through ZyncJobs to connect with top talent.

What You Will Do
${respText}

What We Are Looking For
${reqText}

Technical Skills & Expertise
${skills}

What Makes You Stand Out
- Strong attention to detail with a commitment to delivering high-quality work
- Ability to work effectively both independently and as part of a collaborative team
- Clear and confident communication with stakeholders at all levels
- Ownership mindset with a results-driven, proactive approach
- Adaptability and eagerness to learn in a fast-paced environment

Experience & Education
${education}

Compensation & Benefits
Salary: ${salary ? salary : 'Competitive compensation package commensurate with experience'}
${benefitsText}

How to Apply
Submit your application using the application options on this listing.`;
  };

  // Extract bullet points from a named section in JD text
  const extractSectionFromJD = (text: string, headings: string[]): string[] => {
    for (const heading of headings) {
      const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = text.match(new RegExp(`${escaped}\\s*\\n([\\s\\S]*?)(?=\\n[A-Z][^\\n]{2,}\\n|$)`, 'i'));
      if (match) {
        return match[1]
          .split('\n')
          .map(l => l.replace(/^[-\u2022\u2013\*\d+\.\)\s]+/, '').trim())
          .filter(l => l.length > 10);
      }
    }
    return [];
  };

  // Auto-generate job description and populate skills/education
  const generateJobDescription = async (jobTitle: string, forceUpdate = false) => {
    if (hasImportedDescription) return;
    if (!jobTitle) {
      setNotification({ type: 'error', message: 'Please enter a job title', isVisible: true });
      return;
    }
    setIsGeneratingDescription(true);
    // Always read latest state via ref to avoid stale closure
    const currentJobData = jobDataRef.current;
    const isFresherRole = isFresherExperience(currentJobData.experienceRange);
    try {
      const context = {
        jobType: currentJobData.jobType,
        experienceRange: currentJobData.experienceRange,
        skills: forceUpdate ? [] : currentJobData.skills,
        salary: salaryModified ? getJobPay(currentJobData)?.label : undefined,
        benefits: currentJobData.benefits,
        educationLevel: currentJobData.educationLevel,
        existingDescription: '',  // always generate fresh — never recycle old JD
        responsibilities: [],     // always empty so AI generates for the current jobTitle
        requirements: [],         // always empty so AI generates for the current jobTitle
      };

      // Try AI first — fall back to local only if AI fails
      let jdText = '';
      if (!isFresherRole) try {
        const raw = await mistralAIService.generateJobDescription(
          jobTitle,
          jobData.companyName || user?.companyName || user?.company || '',
          jobData.jobLocation || '',
          context
        );
        if (typeof raw === 'string' && raw.trim() && raw !== '[object Object]') {
          jdText = raw.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*\*([^*]+)\*/g, '$1');
        }
      } catch { /* AI failed, use local */ }

      if (!jdText) {
        jdText = generateLocalJD(jobTitle, jobData.companyName || '', jobData.jobLocation || '', context);
      }
      updateJobData('jobDescription', jdText);
      setJdTab('preview');

      const parsedSkills = parseSkillsFromJobDescription(jdText, jobTitle);
      if (!forceUpdate) {
        const { skills: titleSkills, education } = getJobTitleDefaults(jobTitle);
        const { responsibilities: titleResponsibilities, requirements: titleRequirements } = getJobTitleResponsibilitiesAndRequirements(jobTitle);
        const combinedSkills = [...new Set([...parsedSkills, ...titleSkills])].slice(0, 12);
        if (currentJobData.skills.length === 0 || currentJobData.skills.every(s => ['AWS','Azure','GitHub','IT','Java','Linux','Python','SQL','Version control'].includes(s))) {
          updateJobData('skills', combinedSkills);
        }
        if (currentJobData.educationLevel === "Bachelor's degree") updateJobData('educationLevel', education);
        if (currentJobData.responsibilities.length === 0) updateJobData('responsibilities', titleResponsibilities);
        if (currentJobData.requirements.length === 0) {
          updateJobData('requirements', isFresherRole
            ? extractSectionFromJD(jdText, ['What We Are Looking For'])
            : titleRequirements);
        }
      } else {
        // forceUpdate: always replace skills/responsibilities/requirements for the new title
        const { skills: titleSkills, education } = getJobTitleDefaults(jobTitle);
        const { responsibilities: titleResponsibilities, requirements: titleRequirements } = getJobTitleResponsibilitiesAndRequirements(jobTitle);
        const combinedSkills = [...new Set([...parsedSkills, ...titleSkills])].slice(0, 12);
        updateJobData('skills', combinedSkills);
        updateJobData('educationLevel', education);
        // Extract from new JD first; fall back to title defaults
        const extractedResp = extractSectionFromJD(jdText, ['What You Will Do', 'Key Responsibilities', 'Job Responsibilities', 'Responsibilities']);
        const extractedReq = extractSectionFromJD(jdText, ['What We Are Looking For', 'Requirements', 'Qualifications']);
        updateJobData('responsibilities', extractedResp.length > 0 ? extractedResp : titleResponsibilities);
        updateJobData('requirements', extractedReq.length > 0 ? extractedReq : titleRequirements);
      }
      setNotification({ type: 'success', message: 'Job description generated!', isVisible: true });
    } catch (error) {
      console.error('Job description generation failed:', error);
      setNotification({ type: 'error', message: 'Failed to generate job description.', isVisible: true });
    } finally {
      setIsGeneratingDescription(false);
    }
  };

  // Enhanced skill parsing from job description
  const parseSkillsFromJobDescription = (jobDescription: string, jobTitle: string = ''): string[] => {
    if (!jobDescription) return [];
    
    const text = (jobDescription + ' ' + jobTitle).toLowerCase();
    const extractedSkills = new Set<string>();
    
    // Comprehensive skill database with variations
    const skillDatabase = {
      // Programming Languages
      'javascript': ['javascript', 'js', 'node.js', 'nodejs', 'react', 'vue', 'angular'],
      'python': ['python', 'django', 'flask', 'fastapi', 'pandas', 'numpy', 'scipy'],
      'java': ['java', 'spring', 'hibernate', 'maven', 'gradle'],
      'typescript': ['typescript', 'ts'],
      'c#': ['c#', 'csharp', '.net', 'dotnet', 'asp.net'],
      'php': ['php', 'laravel', 'symfony', 'codeigniter'],
      'ruby': ['ruby', 'rails', 'ruby on rails'],
      'go': ['golang', 'go'],
      'rust': ['rust'],
      'kotlin': ['kotlin'],
      'swift': ['swift', 'ios'],
      'scala': ['scala'],
      'r': ['r programming'],
      'matlab': ['matlab'],
      'perl': ['perl'],
      'shell': ['bash', 'shell', 'powershell', 'zsh'],
      
      // Frontend Technologies
      'react': ['react', 'reactjs', 'react.js', 'jsx'],
      'angular': ['angular', 'angularjs'],
      'vue.js': ['vue', 'vuejs', 'vue.js'],
      'html': ['html', 'html5'],
      'css': ['css', 'css3', 'scss', 'sass', 'less'],
      'bootstrap': ['bootstrap'],
      'tailwind css': ['tailwind', 'tailwindcss'],
      'material-ui': ['material-ui', 'mui'],
      'jquery': ['jquery'],
      
      // Backend Technologies
      'node.js': ['node', 'nodejs', 'node.js', 'express'],
      'express.js': ['express', 'expressjs'],
      'django': ['django'],
      'flask': ['flask'],
      'spring boot': ['spring boot', 'springboot'],
      'laravel': ['laravel'],
      'rails': ['rails', 'ruby on rails'],
      
      // Databases
      'mysql': ['mysql'],
      'postgresql': ['postgresql', 'postgres'],
      'mongodb': ['mongodb', 'mongo'],
      'redis': ['redis'],
      'elasticsearch': ['elasticsearch', 'elastic search'],
      'oracle': ['oracle db', 'oracle database'],
      'sql server': ['sql server', 'mssql'],
      'sqlite': ['sqlite'],
      'cassandra': ['cassandra'],
      'dynamodb': ['dynamodb'],
      
      // Cloud Platforms
      'aws': ['aws', 'amazon web services', 'ec2', 's3', 'lambda', 'rds', 'cloudformation'],
      'azure': ['azure', 'microsoft azure'],
      'gcp': ['gcp', 'google cloud', 'google cloud platform'],
      'docker': ['docker', 'containerization'],
      'kubernetes': ['kubernetes', 'k8s'],
      
      // DevOps & Tools
      'git': ['git', 'github', 'gitlab', 'bitbucket'],
      'jenkins': ['jenkins'],
      'ci/cd': ['ci/cd', 'continuous integration', 'continuous deployment'],
      'terraform': ['terraform'],
      'ansible': ['ansible'],
      'puppet': ['puppet'],
      'chef': ['chef'],
      
      // Testing
      'jest': ['jest'],
      'cypress': ['cypress'],
      'selenium': ['selenium'],
      'junit': ['junit'],
      'pytest': ['pytest'],
      'mocha': ['mocha'],
      'jasmine': ['jasmine'],
      
      // Data Science & Analytics
      'machine learning': ['machine learning', 'ml', 'artificial intelligence', 'ai'],
      'deep learning': ['deep learning', 'neural networks'],
      'tensorflow': ['tensorflow'],
      'pytorch': ['pytorch'],
      'pandas': ['pandas'],
      'numpy': ['numpy'],
      'scikit-learn': ['scikit-learn', 'sklearn'],
      'tableau': ['tableau'],
      'power bi': ['power bi', 'powerbi'],
      'spark': ['apache spark', 'spark'],
      'hadoop': ['hadoop'],
      
      // Mobile Development
      'react native': ['react native'],
      'flutter': ['flutter'],
      'android': ['android'],
      'ios': ['ios', 'swift'],
      'xamarin': ['xamarin'],
      
      // Design
      'figma': ['figma'],
      'sketch': ['sketch'],
      'adobe xd': ['adobe xd', 'xd'],
      'photoshop': ['photoshop'],
      'illustrator': ['illustrator'],
      'ui/ux': ['ui/ux', 'ui', 'ux', 'user experience', 'user interface'],
      
      // Project Management
      'agile': ['agile', 'scrum', 'kanban'],
      'jira': ['jira'],
      'trello': ['trello'],
      'asana': ['asana'],
      'confluence': ['confluence'],
      
      // Business Skills
      'excel': ['excel', 'microsoft excel'],
      'powerpoint': ['powerpoint', 'ppt'],
      'word': ['microsoft word', 'ms word'],
      'salesforce': ['salesforce', 'crm'],
      'sap': ['sap'],
      'erp': ['erp'],
      
      // Soft Skills
      'communication': ['communication', 'verbal communication', 'written communication'],
      'leadership': ['leadership', 'team lead', 'team management'],
      'problem solving': ['problem solving', 'analytical thinking'],
      'teamwork': ['teamwork', 'collaboration', 'team player'],
      'project management': ['project management', 'pmp']
    };
    
    // Extract skills using pattern matching
    Object.entries(skillDatabase).forEach(([skill, variations]) => {
      variations.forEach(variation => {
        const pattern = new RegExp(`\\b${variation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
        if (pattern.test(text)) {
          extractedSkills.add(skill);
        }
      });
    });
    
    // Additional pattern-based extraction for common skill formats
    const skillPatterns = [
      /\b([A-Z][a-z]+(?:\.[a-z]+)+)\b/g, // Framework patterns like React.js, Vue.js
      /\b([A-Z]{2,})\b/g, // Acronyms like AWS, API, SQL
      /\b(\w+(?:-\w+)+)\b/g, // Hyphenated skills like machine-learning
    ];
    
    skillPatterns.forEach(pattern => {
      const matches = text.match(pattern);
      if (matches) {
        matches.forEach(match => {
          const cleanMatch = match.toLowerCase().trim();
          if (cleanMatch.length > 2 && cleanMatch.length < 30) {
            // Check if it's a known skill or technology
            const knownTechTerms = ['api', 'sql', 'xml', 'json', 'rest', 'soap', 'mvc', 'orm', 'ide', 'sdk', 'cli'];
            if (knownTechTerms.includes(cleanMatch) || 
                Object.values(skillDatabase).flat().includes(cleanMatch)) {
              extractedSkills.add(cleanMatch.toUpperCase());
            }
          }
        });
      }
    });
    
    // Convert to proper case and filter
    const finalSkills = Array.from(extractedSkills)
      .map(skill => {
        // Proper case conversion
        if (skill === 'javascript') return 'JavaScript';
        if (skill === 'typescript') return 'TypeScript';
        if (skill === 'node.js') return 'Node.js';
        if (skill === 'react') return 'React';
        if (skill === 'angular') return 'Angular';
        if (skill === 'vue.js') return 'Vue.js';
        if (skill === 'python') return 'Python';
        if (skill === 'java') return 'Java';
        if (skill === 'c#') return 'C#';
        if (skill === 'aws') return 'AWS';
        if (skill === 'azure') return 'Azure';
        if (skill === 'docker') return 'Docker';
        if (skill === 'kubernetes') return 'Kubernetes';
        if (skill === 'git') return 'Git';
        if (skill === 'mysql') return 'MySQL';
        if (skill === 'postgresql') return 'PostgreSQL';
        if (skill === 'mongodb') return 'MongoDB';
        if (skill === 'machine learning') return 'Machine Learning';
        if (skill === 'ui/ux') return 'UI/UX Design';
        
        // Default: capitalize first letter
        return skill.charAt(0).toUpperCase() + skill.slice(1);
      })
      .filter(skill => skill.length > 1)
      .slice(0, 15); // Limit to top 15 skills
    
    return finalSkills;
  };

  // Get default responsibilities and requirements based on job title
  const getJobTitleResponsibilitiesAndRequirements = (jobTitle: string) => {
    const title = jobTitle.toLowerCase();
    
    if (title.includes('software') && (title.includes('developer') || title.includes('engineer'))) {
      return {
        responsibilities: [
          'Design, develop, and maintain high-quality software applications',
          'Collaborate with cross-functional teams to define and implement new features',
          'Write clean, maintainable, and efficient code following best practices',
          'Participate in code reviews and provide constructive feedback to team members'
        ],
        requirements: [
          'Bachelor\'s degree in Computer Science, Engineering, or related field',
          'Proficiency in programming languages such as Java, Python, or JavaScript',
          'Experience with software development methodologies and version control systems',
          'Strong problem-solving skills and attention to detail'
        ]
      };
    }
    
    if (title.includes('data') && (title.includes('scientist') || title.includes('analyst'))) {
      return {
        responsibilities: [
          'Analyze large datasets to identify trends, patterns, and business insights',
          'Develop and implement statistical models and machine learning algorithms',
          'Create data visualizations and reports to communicate findings to stakeholders',
          'Collaborate with business teams to understand requirements and provide data-driven solutions'
        ],
        requirements: [
          'Bachelor\'s degree in Statistics, Mathematics, Computer Science, or related field',
          'Proficiency in data analysis tools such as Python, R, SQL, or similar',
          'Experience with data visualization tools like Tableau, Power BI, or similar',
          'Strong analytical and problem-solving skills with attention to detail'
        ]
      };
    }
    
    if (title.includes('marketing')) {
      return {
        responsibilities: [
          'Develop and execute comprehensive marketing strategies and campaigns',
          'Analyze market trends and customer behavior to identify opportunities',
          'Manage social media presence and create engaging content across platforms',
          'Collaborate with sales teams to generate leads and support business growth'
        ],
        requirements: [
          'Bachelor\'s degree in Marketing, Communications, or related field',
          'Experience with digital marketing tools and platforms (Google Analytics, social media)',
          'Strong written and verbal communication skills',
          'Creative thinking and ability to work in a fast-paced environment'
        ]
      };
    }
    
    if (title.includes('sales')) {
      return {
        responsibilities: [
          'Identify and pursue new business opportunities and potential clients',
          'Build and maintain strong relationships with existing and prospective customers',
          'Present products and services to clients and negotiate contracts',
          'Meet and exceed sales targets while providing excellent customer service'
        ],
        requirements: [
          'Bachelor\'s degree in Business, Sales, or related field',
          'Proven track record in sales with strong negotiation skills',
          'Excellent communication and interpersonal skills',
          'Self-motivated with ability to work independently and as part of a team'
        ]
      };
    }
    
    if (title.includes('project manager') || title.includes('program manager')) {
      return {
        responsibilities: [
          'Plan, execute, and deliver projects on time and within budget',
          'Coordinate cross-functional teams and manage project resources effectively',
          'Monitor project progress and communicate status updates to stakeholders',
          'Identify and mitigate project risks while ensuring quality deliverables'
        ],
        requirements: [
          'Bachelor\'s degree in Business, Engineering, or related field',
          'PMP certification or equivalent project management experience',
          'Strong organizational and leadership skills',
          'Proficiency in project management tools and methodologies'
        ]
      };
    }
    
    if (title.includes('hr') || title.includes('human resources')) {
      return {
        responsibilities: [
          'Manage recruitment and selection processes for various positions',
          'Develop and implement HR policies and procedures',
          'Handle employee relations, performance management, and conflict resolution',
          'Ensure compliance with employment laws and company policies'
        ],
        requirements: [
          'Bachelor\'s degree in Human Resources, Psychology, or related field',
          'Knowledge of employment laws and HR best practices',
          'Strong interpersonal and communication skills',
          'Experience with HRIS systems and HR analytics'
        ]
      };
    }
    
    if (title.includes('accountant') || title.includes('accounting')) {
      return {
        responsibilities: [
          'Prepare and maintain accurate financial records and statements',
          'Process accounts payable and receivable transactions',
          'Assist with budget preparation and financial analysis',
          'Ensure compliance with accounting standards and tax regulations'
        ],
        requirements: [
          'Bachelor\'s degree in Accounting, Finance, or related field',
          'Knowledge of accounting principles and financial reporting standards',
          'Proficiency in accounting software and Microsoft Excel',
          'Strong attention to detail and analytical skills'
        ]
      };
    }
    
    if (title.includes('designer') || title.includes('ui') || title.includes('ux')) {
      return {
        responsibilities: [
          'Create user-centered designs for web and mobile applications',
          'Conduct user research and usability testing to inform design decisions',
          'Develop wireframes, prototypes, and high-fidelity mockups',
          'Collaborate with developers and product managers to implement designs'
        ],
        requirements: [
          'Bachelor\'s degree in Design, HCI, or related field',
          'Proficiency in design tools such as Figma, Sketch, or Adobe Creative Suite',
          'Strong portfolio demonstrating UI/UX design skills',
          'Understanding of user-centered design principles and methodologies'
        ]
      };
    }
    
    // Default for other roles
    return {
      responsibilities: [
        'Execute daily tasks and responsibilities according to company standards',
        'Collaborate effectively with team members and stakeholders',
        'Contribute to process improvements and operational efficiency',
        'Maintain professional development and stay current with industry trends'
      ],
      requirements: [
        'Bachelor\'s degree or equivalent experience in relevant field',
        'Strong communication and interpersonal skills',
        'Ability to work independently and manage multiple priorities',
        'Proficiency in relevant tools and technologies for the role'
      ]
    };
  };

  // Get default skills and education based on job title
  const getJobTitleDefaults = (jobTitle: string) => {
    const title = jobTitle.toLowerCase();
    
    if (title.includes('accountant') || title.includes('accounting')) {
      return {
        skills: ['QuickBooks', 'Excel', 'Financial Reporting', 'GAAP', 'Tax Preparation', 'Accounts Payable', 'Accounts Receivable', 'SAP'],
        education: "Bachelor's degree in Accounting or Finance"
      };
    }
    
    if (title.includes('marketing')) {
      return {
        skills: ['Digital Marketing', 'Social Media', 'Google Analytics', 'SEO', 'Content Marketing', 'Email Marketing', 'Adobe Creative Suite', 'Campaign Management'],
        education: "Bachelor's degree in Marketing or Communications"
      };
    }
    
    if (title.includes('sales')) {
      return {
        skills: ['CRM Software', 'Lead Generation', 'Negotiation', 'Customer Relationship Management', 'Sales Forecasting', 'Presentation Skills', 'Cold Calling', 'Salesforce'],
        education: "Bachelor's degree in Business or Sales"
      };
    }
    
    if (title.includes('hr') || title.includes('human resources')) {
      return {
        skills: ['HRIS', 'Recruitment', 'Employee Relations', 'Performance Management', 'Benefits Administration', 'Training & Development', 'Employment Law', 'Payroll'],
        education: "Bachelor's degree in Human Resources or related field"
      };
    }
    
    if (title.includes('developer') || title.includes('engineer') || title.includes('programmer')) {
      return {
        skills: ['JavaScript', 'Python', 'React', 'Node.js', 'SQL', 'Git', 'AWS', 'Docker'],
        education: "Bachelor's degree in Computer Science or Engineering"
      };
    }

    if (/news|journalist|reporter|anchor|producer|editor|broadcast|media|correspondent|writer|blogger/i.test(title)) {
      return {
        skills: ['News Writing', 'Video Editing', 'Broadcast Journalism', 'Script Writing', 'Adobe Premiere', 'Communication', 'Research', 'Storytelling'],
        education: "Bachelor's degree in Journalism or Mass Communication"
      };
    }
    
    return {
      skills: ['Communication', 'Problem Solving', 'Team Collaboration', 'Time Management', 'Analytical Thinking', 'Microsoft Office', 'Project Management'],
      education: "Bachelor's degree or equivalent experience"
    };
  };

  const fetchAISkillsForTitle = async (title: string) => {
    if (!title || title.length < 3) return;
    const key = cacheKey('job-skills', title.toLowerCase());
    const cached = getCached<string[]>(key);
    if (cached) { setAiSuggestedSkills(cached); return; }
    try {
      const reply = await sendAIMessage(
        [{ role: 'user', content: `List exactly 10 key skills required for a "${title}" job role. Return ONLY a JSON array of skill names, no explanation: ["skill1","skill2",...]` }],
        'You are a job skills expert. Return only a valid JSON array of skill strings.',
        undefined,
        200
      );
      const match = reply.match(/\[[\s\S]*\]/);
      if (match) {
        const skills: string[] = JSON.parse(match[0]).slice(0, 10);
        setCached(key, skills, 60 * 60 * 1000); // cache 1 hour
        setAiSuggestedSkills(skills);
      }
    } catch {
      // fallback to getJobTitleDefaults
      const { skills } = getJobTitleDefaults(title);
      setAiSuggestedSkills(skills);
    }
  };

  // Handle country input change with suggestions
  const handleCountryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    updateJobData('country', value);
    
    if (value.length >= 1) {
      const filtered = countries.filter(country => 
        country.toLowerCase().includes(value.toLowerCase())
      ).slice(0, 8);
      setCountrySuggestions(filtered);
      setShowCountrySuggestions(filtered.length > 0);
    } else {
      setShowCountrySuggestions(false);
    }
  };

  const selectCountry = (country: string) => {
    updateJobData('country', country);
    setShowCountrySuggestions(false);
  };

  const selectLocation = async (location: string) => {
    updateJobData('jobLocation', location);
    setShowLocationSuggestions(false);
    setLocationSuggestions([]);
    if (location && !/^(remote|hybrid|on-site)$/i.test(location.trim())) {
      // Only auto-fill country if not already set
      setJobData(prev => {
        if (prev.country) return prev;
        const local = getCountryFromCity(location);
        if (local) return { ...prev, country: local };
        fetch(`${API_ENDPOINTS.BASE_URL}/locations/city-country/${encodeURIComponent(location)}`)
          .then(res => res.json())
          .then(data => { if (data.country) updateJobData('country', data.country); })
          .catch(() => {});
        return prev;
      });
    }
  };

  // Smart skill search in job description
  const findSkillInJobDescription = (searchSkill: string): string[] => {
    if (!jobData.jobDescription) return [];
    
    const jdText = jobData.jobDescription.toLowerCase();
    const searchTerm = searchSkill.toLowerCase();
    const foundSkills = new Set<string>();
    
    // Skill mapping for better detection
    const skillMappings: { [key: string]: string[] } = {
      'react': ['react', 'reactjs', 'react.js', 'jsx', 'react native'],
      'angular': ['angular', 'angularjs', 'angular 2+', 'typescript'],
      'vue': ['vue', 'vuejs', 'vue.js', 'nuxt'],
      'node': ['node', 'nodejs', 'node.js', 'express', 'npm'],
      'python': ['python', 'django', 'flask', 'fastapi', 'pandas', 'numpy'],
      'java': ['java', 'spring', 'spring boot', 'hibernate', 'maven'],
      'javascript': ['javascript', 'js', 'es6', 'es2015', 'jquery'],
      'typescript': ['typescript', 'ts'],
      'aws': ['aws', 'amazon web services', 'ec2', 's3', 'lambda', 'cloudformation'],
      'azure': ['azure', 'microsoft azure', 'azure functions'],
      'docker': ['docker', 'containerization', 'containers'],
      'kubernetes': ['kubernetes', 'k8s', 'container orchestration'],
      'git': ['git', 'github', 'gitlab', 'version control'],
      'sql': ['sql', 'mysql', 'postgresql', 'database'],
      'mongodb': ['mongodb', 'mongo', 'nosql'],
      'redis': ['redis', 'caching'],
      'graphql': ['graphql', 'apollo'],
      'rest': ['rest', 'restful', 'api'],
      'microservices': ['microservices', 'microservice architecture'],
      'agile': ['agile', 'scrum', 'kanban'],
      'ci/cd': ['ci/cd', 'continuous integration', 'continuous deployment', 'jenkins'],
      'testing': ['testing', 'unit testing', 'integration testing', 'jest', 'cypress'],
      'machine learning': ['machine learning', 'ml', 'ai', 'artificial intelligence'],
      'data science': ['data science', 'data analysis', 'analytics'],
      'devops': ['devops', 'infrastructure', 'deployment'],
      'linux': ['linux', 'unix', 'bash', 'shell'],
      'windows': ['windows', 'powershell'],
      'mobile': ['mobile', 'ios', 'android', 'react native', 'flutter'],
      'frontend': ['frontend', 'front-end', 'ui', 'user interface'],
      'backend': ['backend', 'back-end', 'server-side'],
      'fullstack': ['fullstack', 'full-stack', 'full stack']
    };
    
    // Check if the search term or its variations exist in JD
    const variations = skillMappings[searchTerm] || [searchTerm];
    
    variations.forEach(variation => {
      const regex = new RegExp(`\\b${variation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
      if (regex.test(jdText)) {
        // Add the properly formatted skill name
        const properSkillName = formatSkillName(variation);
        foundSkills.add(properSkillName);
      }
    });
    
    // Also run the comprehensive parsing to find related skills
    const allParsedSkills = parseSkillsFromJobDescription(jobData.jobDescription, jobData.jobTitle);
    
    // Filter parsed skills that are related to the search term
    allParsedSkills.forEach(skill => {
      const skillLower = skill.toLowerCase();
      if (skillLower.includes(searchTerm) || searchTerm.includes(skillLower)) {
        foundSkills.add(skill);
      }
    });
    
    return Array.from(foundSkills);
  };
  
  // Format skill names properly
  const formatSkillName = (skill: string): string => {
    const skillFormatting: { [key: string]: string } = {
      'javascript': 'JavaScript',
      'typescript': 'TypeScript',
      'nodejs': 'Node.js',
      'node.js': 'Node.js',
      'reactjs': 'React',
      'react.js': 'React',
      'vuejs': 'Vue.js',
      'vue.js': 'Vue.js',
      'angularjs': 'Angular',
      'mysql': 'MySQL',
      'postgresql': 'PostgreSQL',
      'mongodb': 'MongoDB',
      'aws': 'AWS',
      'gcp': 'GCP',
      'ui/ux': 'UI/UX Design',
      'ci/cd': 'CI/CD',
      'api': 'API',
      'rest': 'REST API',
      'graphql': 'GraphQL',
      'html': 'HTML',
      'css': 'CSS',
      'sql': 'SQL'
    };
    
    const lowerSkill = skill.toLowerCase();
    return skillFormatting[lowerSkill] || skill.charAt(0).toUpperCase() + skill.slice(1);
  };
  
  // Enhanced skill addition with JD parsing
  const addSkillWithParsing = (inputSkill: string) => {
    const trimmedSkill = inputSkill.trim();
    if (!trimmedSkill) return;
    
    // First, add the manually entered skill if it's not already there
    const formattedSkill = formatSkillName(trimmedSkill);
    const currentSkills = [...jobData.skills];
    
    // Check if skill already exists to prevent duplicates
    if (currentSkills.includes(formattedSkill)) {
      setSkillInput('');
      setShowSkillSuggestions(false);
      return;
    }
    
    currentSkills.push(formattedSkill);
    
    // Then, search for related skills in the job description
    const foundSkills = findSkillInJobDescription(trimmedSkill);
    
    // Add found skills that aren't already in the list
    const newSkills = foundSkills.filter(skill => !currentSkills.includes(skill));
    
    if (newSkills.length > 0) {
      const updatedSkills = [...currentSkills, ...newSkills].slice(0, 15); // Limit to 15 skills
      updateJobData('skills', updatedSkills);
      
      setNotification({
        type: 'success',
        message: `Added "${formattedSkill}" and found ${newSkills.length} related skills from JD: ${newSkills.join(', ')}`,
        isVisible: true
      });
    } else {
      updateJobData('skills', currentSkills);
      
      if (jobData.jobDescription) {
        setNotification({
          type: 'info',
          message: `Added "${formattedSkill}" - no additional related skills found in JD`,
          isVisible: true
        });
      }
    }
    
    setSkillInput('');
    setShowSkillSuggestions(false);
  };

  const removeSkill = (skillToRemove: string) => {
    updateJobData('skills', jobData.skills.filter(skill => skill !== skillToRemove));
  };

  const validateStep = (step: number): { isValid: boolean; message: string } => {
    switch (step) {
      case 1:
        if (!Number.isSafeInteger(jobData.numberOfPeople) || jobData.numberOfPeople < 0) {
          return { isValid: false, message: 'Enter a whole number of openings or leave it blank' };
        }
        if (!jobData.jobTitle.trim()) return { isValid: false, message: 'Job title is required' };
        if (!jobData.jobLocation.trim()) return { isValid: false, message: 'Job location is required' };
        if (!jobData.jobCategory.trim()) return { isValid: false, message: 'Job category is required' };
        if (!jobData.country.trim()) return { isValid: false, message: 'Country is required' };
        if (jobData.experienceSelection === 'range' && !jobData.experienceRange) {
          return { isValid: false, message: 'Select an experience range or choose Not specified' };
        }
        if (experienceMax && parseInt(experienceMin, 10) > parseInt(experienceMax, 10)) {
          return { isValid: false, message: 'Maximum experience must be at least the minimum experience' };
        }
        break;
      case 2:
        // Step 2 is removed - no validation needed
        break;
      case 3:
        if (!Array.isArray(jobData.jobType) || jobData.jobType.length === 0) {
          return { isValid: false, message: 'At least one job type is required' };
        }
        break;
      case 4:
        // Salary section is now optional
        if (salaryModified && jobData.payType === 'Range' && jobData.minSalary && jobData.maxSalary) {
          const minNum = parseSalaryNumber(jobData.minSalary);
          const maxNum = parseSalaryNumber(jobData.maxSalary);
          if (minNum > 0 && maxNum > 0 && maxNum < minNum) {
            return { isValid: false, message: 'Maximum salary must be greater than or equal to the minimum salary' }
      if (maxNum > 500000000) {
        return { isValid: false, message: 'Maximum salary cannot exceed ₹50 Crore. Use format like 8L, 25L, or 1Cr.' };
      };
          }
        }
        break;
      case 5:
        if (jobData.skills.length === 0) return { isValid: false, message: 'At least one skill is required' };
        const education = Array.isArray(jobData.educationLevel) ? jobData.educationLevel : jobData.educationLevel ? [jobData.educationLevel] : [];
        if (education.length === 0) return { isValid: false, message: 'Education level is required' };
        break;
      case 6:
        if (!jobData.jobDescription.trim()) return { isValid: false, message: 'Job description is required' };
        if (hasImportedDescription && jobData.jobDescription.trim().length > 5000) {
          return { isValid: false, message: 'Shorten the job description to 5,000 characters before publishing.' };
        }
        break;
    }
    return { isValid: true, message: '' };
  };

  const nextStep = () => {
    const validation = validateStep(currentStep);
    if (!validation.isValid) {
      setNotification({
        type: 'error',
        message: validation.message,
        isVisible: true
      });
      return;
    }
    
    // Skip step 2 - go directly from step 1 to step 3
    if (currentStep === 1) {
      setCurrentStep(3);
    } else if (currentStep < 7) {
      const nextStepNum = currentStep + 1;
      setCurrentStep(nextStepNum);
      // Auto-generate JD when entering step 6 ONLY if no JD exists yet
      if (!hasImportedDescription && nextStepNum === 6 && jobData.jobTitle && !jobData.jobDescription.trim()) {
        setTimeout(() => generateJobDescription(jobData.jobTitle), 300);
      }
      // If skipping to review (step 7) and JD is empty, generate it now
      if (!hasImportedDescription && nextStepNum === 7 && !jobData.jobDescription.trim() && jobData.jobTitle) {
        setTimeout(() => generateJobDescription(jobData.jobTitle, true), 300);
      }
    }
    
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const prevStep = () => {
    // Skip step 2 - go directly from step 3 to step 1
    if (currentStep === 3) {
      setCurrentStep(1);
    } else if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
    
    // Scroll to top smoothly when moving to previous step
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };


  const experienceSelection = jobData.experienceSelection ?? (isFresherExperience(jobData.experienceRange)
    ? 'fresher'
    : jobData.experienceRange ? 'range' : 'unspecified');
  const [experienceMin = '', experienceMax = ''] = experienceSelection === 'range'
    ? jobData.experienceRange.split(' - ')
    : [];

  const renderStep1 = () => (
    <div className="px-6 py-8">
      <div className="flex justify-between items-center mb-8">
        <BackButton 
          onClick={() => isEditMode ? onNavigate('job-management') : mode === 'parse' ? onNavigate('job-parsing') : onNavigate('job-posting-selection')}
          text={isEditMode ? 'Back to Jobs' : mode === 'parse' ? 'Back to Parser' : 'Back to Selection'}
        />
        <button onClick={() => onNavigate('dashboard')} className="text-gray-500 text-2xl hover:text-gray-700">×</button>
      </div>
      
      <div className="space-y-8">
        <div className="relative">
          <AutocompleteCombobox
            label="Job title *"
            value={jobData.jobTitle}
            onChange={(val) => {
              updateJobData('jobTitle', val);
              if (val.length >= 3) fetchAISkillsForTitle(val);
            }}
            options={jobTitleOptions}
            allowCustom
            customLabel="Use custom title"
            placeholder="e.g. Software Engineer"
            required
            autoFocus
          />
        </div>

        <div className="max-w-xs">
          <label htmlFor="job-openings" className="mb-2 block text-sm font-medium text-gray-800">
            Number of openings <span className="font-normal text-gray-500">(optional)</span>
          </label>
          <input
            id="job-openings"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            placeholder="e.g. 3"
            value={jobData.numberOfPeople || ''}
            onChange={(event) => updateJobData('numberOfPeople', Number(event.target.value))}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
        </div>
        
        <div>
          <AutocompleteCombobox
            label="Job location type *"
            value={jobData.locationType}
            onChange={(val) => updateJobData('locationType', val)}
            options={[
              { value: 'In person', label: 'In person' },
              { value: 'Remote', label: 'Remote' },
              { value: 'Hybrid', label: 'Hybrid' },
            ]}
            placeholder="Select location type"
          />
        </div>
        
        <div>
          <label className="block text-gray-700 font-medium mb-3">Company for this job *</label>
          <div className="w-full border border-gray-200 bg-gray-50 rounded-lg px-4 py-3 text-lg text-gray-700">
            {jobData.companyName || (user?.companyName || user?.company || 'Your Company')}
          </div>
        </div>
        
        <div className="relative">
          <label className="block text-gray-700 font-medium mb-2">What is the job location? *</label>
          <p className="text-gray-500 text-sm mb-3">Enter city, region, or select Remote</p>
          <div className="relative">
            <input
              type="text"
              value={jobData.jobLocation}
              onChange={handleLocationChange}
              onBlur={(e) => handleLocationBlur(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-4 py-3 pr-10 text-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="e.g. Chennai, Remote, Bangalore"
            />
            {isLoadingLocations && (
              <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                <div className="animate-spin w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full"></div>
              </div>
            )}
          </div>
          {showLocationSuggestions && locationSuggestions.length > 0 && (
            <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-48 overflow-y-auto">
              {locationSuggestions.map((location, index) => (
                <div
                  key={index}
                  onMouseDown={() => selectLocation(location)}
                  className="w-full text-left px-4 py-3 hover:bg-blue-50 text-sm border-b last:border-b-0 transition-colors flex items-center justify-between group cursor-pointer"
                >
                  <span>{location}</span>
                  <span className="text-xs text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity">📍</span>
                </div>
              ))}
            </div>
          )}
        </div>
        
        <div>
          <label className="block text-gray-700 font-medium mb-3">Job Category *</label>
          {(() => {
            const JOB_CATEGORIES = [
              'Information Technology','Software Development','Data Science & Analytics',
              'Sales & Marketing','Finance & Accounting','Human Resources','Operations',
              'Customer Service','Healthcare','Engineering','Education','Legal',
              'Manufacturing','Retail','Construction','Hospitality & Tourism',
              'Media & Communications','Logistics & Supply Chain','Real Estate','Oil & Gas',
              'Telecommunications','Banking & Insurance','Other',
            ];
            const filtered = JOB_CATEGORIES.filter(c => c.toLowerCase().includes(catInput.toLowerCase()));
            return (
              <div className="relative">
                <div
                  className={`flex items-center border rounded-lg px-4 py-3 bg-white cursor-text ${
                    catOpen ? 'border-blue-500 ring-2 ring-blue-100' : 'border-gray-300 hover:border-gray-400'
                  }`}
                  onClick={() => setCatOpen(true)}
                >
                  <input
                    type="text"
                    value={catInput}
                    onChange={(e) => { setCatInput(e.target.value); updateJobData('jobCategory', e.target.value); setCatOpen(true); }}
                    onFocus={() => setCatOpen(true)}
                    onBlur={() => setTimeout(() => setCatOpen(false), 150)}
                    placeholder="Select or type a category..."
                    className="flex-1 outline-none text-base bg-transparent text-gray-800 placeholder-gray-400"
                  />
                  <svg className={`w-4 h-4 text-gray-400 ml-2 transition-transform ${catOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                </div>
                {catOpen && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
                    {filtered.length === 0 && catInput && (
                      <button
                        type="button"
                        onMouseDown={() => { updateJobData('jobCategory', catInput); setCatInput(catInput); setCatOpen(false); }}
                        className="w-full text-left px-4 py-2.5 text-sm text-blue-600 hover:bg-blue-50"
                      >
                        + Add "{catInput}"
                      </button>
                    )}
                    {filtered.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onMouseDown={() => { updateJobData('jobCategory', cat); setCatInput(cat); setCatOpen(false); }}
                        className={`w-full text-left px-4 py-2.5 text-sm hover:bg-blue-50 flex items-center justify-between ${
                          jobData.jobCategory === cat ? 'text-blue-600 font-medium bg-blue-50' : 'text-gray-700'
                        }`}
                      >
                        {cat}
                        {jobData.jobCategory === cat && <svg className="w-4 h-4 text-blue-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
        
        <div>
          <label className="block text-gray-700 font-medium mb-3">Nationality Restriction</label>
          <p className="text-gray-500 text-sm mb-2">Specify if this job is open only to a particular nationality.</p>
          {parsedData?.nationalityRestriction && (
            <p className="text-xs text-green-600 mb-2">✨ Auto-detected from JD: <strong>{parsedData.nationalityRestriction}</strong></p>
          )}
          {(() => {
            const NAT_OPTIONS = [
              'Oman National Only','UAE National Only','Saudi National Only',
              'Bahrain National Only','Kuwait National Only','Qatar National Only',
              'GCC National Only','Indian National Only','No restriction (Open to all)',
            ];
            const filtered = NAT_OPTIONS.filter(n => n.toLowerCase().includes(natInput.toLowerCase()));
            return (
              <div className="relative">
                <div
                  className={`flex items-center border rounded-lg px-4 py-3 bg-white cursor-text ${
                    natOpen ? 'border-blue-500 ring-2 ring-blue-100' : 'border-gray-300 hover:border-gray-400'
                  }`}
                  onClick={() => setNatOpen(true)}
                >
                  <input
                    type="text"
                    value={natInput}
                    onChange={(e) => { setNatInput(e.target.value); updateJobData('nationalityRestriction', e.target.value === 'No restriction (Open to all)' ? '' : e.target.value); setNatOpen(true); }}
                    onFocus={() => setNatOpen(true)}
                    onBlur={() => setTimeout(() => setNatOpen(false), 150)}
                    placeholder="Select or type nationality restriction..."
                    className="flex-1 outline-none text-base bg-transparent text-gray-800 placeholder-gray-400"
                  />
                  {natInput && (
                    <button type="button" onMouseDown={() => { setNatInput(''); updateJobData('nationalityRestriction', ''); }} className="mr-1 text-gray-400 hover:text-gray-600">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  )}
                  <svg className={`w-4 h-4 text-gray-400 ml-1 transition-transform ${natOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                </div>
                {natOpen && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
                    {filtered.length === 0 && natInput && (
                      <button
                        type="button"
                        onMouseDown={() => { updateJobData('nationalityRestriction', natInput); setNatInput(natInput); setNatOpen(false); }}
                        className="w-full text-left px-4 py-2.5 text-sm text-blue-600 hover:bg-blue-50"
                      >
                        + Add "{natInput}"
                      </button>
                    )}
                    {filtered.map(opt => (
                      <button
                        key={opt}
                        type="button"
                        onMouseDown={() => { const val = opt === 'No restriction (Open to all)' ? '' : opt; updateJobData('nationalityRestriction', val); setNatInput(opt === 'No restriction (Open to all)' ? '' : opt); setNatOpen(false); }}
                        className={`w-full text-left px-4 py-2.5 text-sm hover:bg-blue-50 flex items-center justify-between ${
                          jobData.nationalityRestriction === (opt === 'No restriction (Open to all)' ? '' : opt) ? 'text-blue-600 font-medium bg-blue-50' : 'text-gray-700'
                        }`}
                      >
                        {opt}
                        {jobData.nationalityRestriction === (opt === 'No restriction (Open to all)' ? '' : opt) && <svg className="w-4 h-4 text-blue-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
          {jobData.nationalityRestriction && (
            <p className="mt-2 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
              ⚠️ This job will be prominently marked as <strong>{jobData.nationalityRestriction}</strong> on job listings.
            </p>
          )}
        </div>

        <div>
          <label className="block text-gray-700 font-medium mb-3">
            Urgent Note{' '}
            <span className="text-gray-400 font-normal text-sm">(optional)</span>
          </label>
          <p className="text-gray-500 text-sm mb-2">Highlight urgent requirements. Shown as an orange alert on the job card.</p>
          <textarea
            value={jobData.urgentNote || ''}
            onChange={(e) => updateJobData('urgentNote', e.target.value)}
            rows={2}
            className="w-full border border-orange-300 rounded-lg px-4 py-3 focus:ring-2 focus:ring-orange-400 focus:border-orange-400 text-sm"
            placeholder="e.g. Immediate joiners preferred. Strong analytical skills required."
          />
        </div>

        <div>
          <AutocompleteCombobox
            label="Priority Level *"
            value={jobData.priority || 'Medium'}
            onChange={(val) => updateJobData('priority', val)}
            options={[
              { value: 'Low', label: 'Low Priority' },
              { value: 'Medium', label: 'Medium Priority' },
              { value: 'High', label: 'High Priority' },
              { value: 'Urgent', label: 'Urgent' },
            ]}
            placeholder="Select priority"
          />
        </div>
        
        <div className="relative">
          <label className="block text-gray-700 font-medium mb-3">Country *</label>
          <input
            type="text"
            value={jobData.country}
            onChange={handleCountryChange}
            onFocus={() => jobData.country.length >= 1 && setShowCountrySuggestions(true)}
            onBlur={() => setTimeout(() => setShowCountrySuggestions(false), 200)}
            className="w-full border border-gray-300 rounded-lg px-4 py-3 text-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="e.g. India, United States"
          />
          {showCountrySuggestions && countrySuggestions.length > 0 && (
            <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-48 overflow-y-auto">
              {countrySuggestions.map((country, index) => (
                <button
                  key={index}
                  type="button"
                  onMouseDown={() => selectCountry(country)}
                  className="w-full text-left px-4 py-3 hover:bg-blue-50 text-sm border-b last:border-b-0 transition-colors"
                >
                  {country}
                </button>
              ))}
            </div>
          )}
        </div>
        

        
        <div>
          <label className="block text-gray-700 font-medium mb-3">
            Language(s) required{' '}
            <span className="text-gray-400 font-normal text-sm">(optional)</span>
            {Array.isArray(jobData.language) && jobData.language.length > 0 && mode === 'parse' && (
              <span className="ml-2 text-xs text-green-600">✨ Auto-detected from JD</span>
            )}
          </label>
          {(() => {
            const selected = Array.isArray(jobData.language) ? jobData.language : jobData.language ? [jobData.language] : [];
            return (
              <>
                <div className="flex flex-wrap gap-2 mb-3">
                  {['English', 'Hindi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Arabic'].map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => {
                        const newLangs = selected.includes(lang)
                          ? selected.filter((l: string) => l !== lang)
                          : [...selected, lang];
                        updateJobData('language', newLangs);
                      }}
                      className={`px-4 py-2 border rounded-lg text-sm transition-colors ${
                        selected.includes(lang)
                          ? 'border-blue-600 text-blue-600 bg-blue-50'
                          : 'border-gray-300 text-gray-700 hover:border-gray-400'
                      }`}
                    >
                      {selected.includes(lang) ? '✓' : '+'} {lang}
                    </button>
                  ))}
                  {selected.filter((l: string) => !['English','Hindi','Tamil','Telugu','Kannada','Malayalam','Marathi','Bengali','Gujarati','Punjabi','Arabic'].includes(l)).map((lang: string) => (
                    <span key={lang} className="inline-flex items-center px-3 py-1.5 border border-blue-600 rounded-lg text-sm text-blue-600 bg-blue-50">
                      ✓ {lang}
                      <button type="button" onClick={() => updateJobData('language', selected.filter((l: string) => l !== lang))} className="ml-2 text-blue-400 hover:text-blue-700">×</button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={langInput}
                    onChange={(e) => setLangInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const val = langInput.trim();
                        if (val && !selected.includes(val)) updateJobData('language', [...selected, val]);
                        setLangInput('');
                      }
                    }}
                    placeholder="Type a language and press Enter..."
                    className="flex-1 border border-gray-300 rounded-lg px-4 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = langInput.trim();
                      if (val && !selected.includes(val)) updateJobData('language', [...selected, val]);
                      setLangInput('');
                    }}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 transition-colors"
                  >
                    Add
                  </button>
                </div>
              </>
            );
          })()}
        </div>

        <div>
          <label htmlFor="job-experience-selection" className="block text-gray-700 font-medium mb-3">Experience</label>
          <select
            id="job-experience-selection"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900"
            value={experienceSelection}
            onChange={event => {
              const selection = event.target.value as NonNullable<JobData['experienceSelection']>;
              setJobData(previous => ({
                ...previous,
                experienceSelection: selection,
                experienceRange: selection === 'fresher' ? FRESHER_EXPERIENCE : '',
              }));
            }}
          >
            <option value="unspecified">Not specified</option>
            <option value="fresher">Fresher — no experience required</option>
            <option value="range">Experience range</option>
          </select>
          {mode === 'parse' && !jobData.experienceSelection && jobData.experienceRange && (
            <p className="text-xs text-green-600 mb-2">✨ Auto-extracted from JD: <strong>{jobData.experienceRange}</strong></p>
          )}
          {mode === 'parse' && jobData.noticePeriod && (
            <p className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded px-3 py-2 mb-3">
              📋 <strong>Note from JD:</strong> {jobData.noticePeriod}
            </p>
          )}
          {experienceSelection === 'range' && <div className="mt-3 flex gap-4">
            <div className="flex-1">
              <AutocompleteCombobox
                label="Min Experience"
                value={experienceMin}
                onChange={(val) => {
                  updateJobData('experienceRange', experienceMax ? `${val || '0 years'} - ${experienceMax}` : val);
                }}
                options={[0,1,2,3,4,5,6,7,8,9,10,12,15,20].map(y => ({
                  value: `${y} year${y !== 1 ? 's' : ''}`,
                  label: `${y} year${y !== 1 ? 's' : ''}`,
                }))}
                placeholder="Select"
              />
            </div>
            <div className="flex-1">
              <AutocompleteCombobox
                label="Max Experience"
                value={experienceMax}
                onChange={(val) => {
                  updateJobData('experienceRange', val ? `${experienceMin || '0 years'} - ${val}` : experienceMin);
                }}
                options={[1,2,3,4,5,6,7,8,9,10,12,15,20,25].map(y => ({
                  value: `${y} year${y !== 1 ? 's' : ''}`,
                  label: `${y} year${y !== 1 ? 's' : ''}`,
                }))}
                placeholder="Select"
              />
            </div>
          </div>}
        </div>

      </div>
      
      <div className="flex justify-end mt-16">
        <button
          onClick={nextStep}
          className="bg-blue-600 text-white px-8 py-3 rounded-lg font-medium flex items-center space-x-2 hover:bg-blue-700"
        >
          <span>Continue</span>
          <span>→</span>
        </button>
      </div>
    </div>
  );

  const renderStep3 = () => (
    <div className="px-6 py-8">
      <div className="space-y-8">
        <div>
          <label className="block text-gray-700 font-medium mb-6">Job type *</label>
          <div className="flex flex-wrap gap-4">
            {['Full-time', 'Part-time', 'Contract', 'Temporary', 'Internship'].map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => {
                  const newTypes = jobData.jobType.includes(type)
                    ? jobData.jobType.filter(t => t !== type)
                    : [...jobData.jobType, type];
                  updateJobData('jobType', newTypes);
                }}
                className={`px-6 py-3 border rounded-lg font-medium transition-colors ${
                  jobData.jobType.includes(type)
                    ? 'border-blue-600 text-blue-600 bg-blue-50'
                    : 'border-gray-300 text-gray-700 hover:border-gray-400'
                }`}
              >
                + {type}
              </button>
            ))}
          </div>
        </div>
      </div>
      
      <div className="flex justify-between items-center mt-12">
        <button
          onClick={prevStep}
          className="flex items-center space-x-2 text-blue-600 font-medium hover:text-blue-700"
        >
          <span>←</span>
          <span>Back</span>
        </button>
        <button
          onClick={nextStep}
          className="bg-blue-600 text-white px-8 py-3 rounded-lg font-medium flex items-center space-x-2 hover:bg-blue-700"
        >
          <span>Continue</span>
          <span>→</span>
        </button>
      </div>
    </div>
  );

  const renderStep4 = () => (
    <div className="px-6 py-8">
      <div className="space-y-8">
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-gray-700 font-medium">Pay (optional)</h3>
            {salaryModified && (
              <button
                onClick={() => {
                  updateJobData('minSalary', '');
                  updateJobData('maxSalary', '');
                  setSalaryModified(false);
                  setNotification({
                    type: 'info',
                    message: 'Salary information cleared - job description will not include salary',
                    isVisible: true
                  });
                }}
                className="text-red-600 hover:text-red-700 text-sm font-medium flex items-center space-x-1"
              >
                <span>×</span>
                <span>Clear Salary</span>
              </button>
            )}
          </div>
          <p className="text-gray-500 text-sm mb-6">You can skip this section or add pay information to attract more candidates.</p>
          
          <div className="flex flex-wrap gap-3 items-end">
            <div className="w-full sm:w-[180px] sm:shrink-0">
              <AutocompleteCombobox
                label="Show pay by"
                value={jobData.payType}
                onChange={(val) => {
                  updateJobData('payType', val);
                  if (val === 'Maximum amount') updateJobData('minSalary', '');
                  if (val === 'Starting amount') updateJobData('maxSalary', '');
                  if (val === 'Exact amount') { updateJobData('minSalary', ''); updateJobData('maxSalary', ''); }
                }}
                options={[
                  { value: 'Range', label: 'Range' },
                  { value: 'Starting amount', label: 'Starting amount' },
                  { value: 'Maximum amount', label: 'Maximum amount (Upto)' },
                  { value: 'Exact amount', label: 'Exact amount' },
                ]}
                placeholder="Select pay type"
              />
            </div>
            
            <div className="w-full sm:w-44 sm:shrink-0">
              <AutocompleteCombobox
                id="job-currency"
                label="Currency"
                value={normalizeCurrencyCode(jobData.currency)}
                selectedLabel={(() => {
                  const current = getCurrencyByCode(normalizeCurrencyCode(jobData.currency));
                  return current.symbol !== current.code ? `${current.symbol} ${current.code}` : current.code;
                })()}
                onChange={(val) => updateJobData('currency', normalizeCurrencyCode(val))}
                options={CURRENCIES.map((c) => ({
                  value: c.code,
                  label: `${c.symbol !== c.code ? `${c.symbol} ` : ''}${c.code} — ${c.name} (${c.country})`,
                }))}
                renderOption={(opt, isSelected) => {
                  const c = getCurrencyByCode(opt.value);
                  return (
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="inline-flex items-center justify-center min-w-[2.25rem] px-1.5 py-0.5 rounded bg-gray-100 text-gray-800 text-xs font-semibold flex-shrink-0">
                        {c.symbol}
                      </span>
                      <span className={`text-sm font-semibold flex-shrink-0 ${isSelected ? 'text-blue-700' : 'text-gray-900'}`}>
                        {c.code}
                      </span>
                      <span className="text-sm text-gray-600 whitespace-normal leading-snug">
                        {c.name}
                      </span>
                    </div>
                  );
                }}
                placeholder="Select currency"
                maxOptions={CURRENCIES.length}
                openOnFocus
                preserveValueOnSearch
                dropdownClassName="left-0 w-full sm:w-80 max-w-[calc(100vw-3rem)]"
              />
            </div>
            
            {jobData.payType !== 'Maximum amount' && (
              <div className="min-w-0 flex-1 basis-28 sm:w-32 sm:flex-none">
                <label className="block text-gray-600 text-sm mb-2">
                  {jobData.payType === 'Starting amount' ? 'Starting amount' : jobData.payType === 'Exact amount' ? 'Amount' : 'Minimum'}
                </label>
                <input
                  type="text"
                  value={salaryFocused === 'min' ? jobData.minSalary : (jobData.minSalary ? formatSalary(jobData.minSalary, jobData.currency) : '')}
                  onFocus={() => setSalaryFocused('min')}
                  onChange={(e) => {
                    updateJobData('minSalary', e.target.value.replace(/[^0-9.,kKcClLrR\s]/g, ''));
                    setSalaryModified(true);
                  }}
                  onBlur={() => setSalaryFocused(null)}
                  placeholder={normalizeCurrencyCode(jobData.currency) === 'INR' ? 'e.g. 5L or 500000' : 'e.g. 50K or 50000'}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            )}
            
            {jobData.payType === 'Range' && (
              <div className="hidden sm:flex items-end pb-2">
                <span className="text-gray-500">to</span>
              </div>
            )}
            
            {jobData.payType !== 'Starting amount' && jobData.payType !== 'Exact amount' && (
              <div className="min-w-0 flex-1 basis-28 sm:w-32 sm:flex-none">
                <label className="block text-gray-600 text-sm mb-2">
                  {jobData.payType === 'Maximum amount' ? 'Upto (Maximum)' : 'Maximum'}
                </label>
                <input
                  type="text"
                  value={salaryFocused === 'max' ? jobData.maxSalary : (jobData.maxSalary ? formatSalary(jobData.maxSalary, jobData.currency) : '')}
                  onFocus={() => setSalaryFocused('max')}
                  onChange={(e) => {
                    updateJobData('maxSalary', e.target.value.replace(/[^0-9.,kKcClLrR\s]/g, ''));
                    setSalaryModified(true);
                  }}
                  onBlur={() => setSalaryFocused(null)}
                  placeholder={normalizeCurrencyCode(jobData.currency) === 'INR' ? 'e.g. 8L or 800000' : 'e.g. 80K or 80000'}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            )}
          </div>
          {/* Salary preview hint */}
          {salaryModified && jobData.payType === 'Range' && jobData.minSalary && jobData.maxSalary &&
           parseSalaryNumber(jobData.maxSalary) > 0 && parseSalaryNumber(jobData.maxSalary) < parseSalaryNumber(jobData.minSalary) ? (
            <p className="text-xs text-red-600 font-medium mt-2">
              Maximum salary cannot be lower than the minimum salary.
            </p>
          ) : jobPay && (
            <p className="text-xs text-gray-500 mt-2">
              Preview: {jobPay.label}
            </p>
          )}
          
          <div className="mt-4">
            <AutocompleteCombobox
              label="Rate"
              value={jobData.payRate}
              onChange={(val) => updateJobData('payRate', val)}
              options={[
                { value: 'per year', label: 'per year' },
                { value: 'per month', label: 'per month' },
                { value: 'per hour', label: 'per hour' },
              ]}
              placeholder="Select rate"
            />
          </div>
          
          {/* Salary Status Indicator */}
          <div className="mt-4 p-3 rounded-lg border">
            <div className="flex items-center space-x-2">
              {salaryModified ? (
                <>
                  <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                  <span className="text-sm text-green-700 font-medium">Salary will be included in job description</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 bg-gray-400 rounded-full"></span>
                  <span className="text-sm text-gray-600">Salary is optional - will show "Competitive salary" if not specified</span>
                </>
              )}
            </div>
          </div>
        </div>
        
        <div>
          <h3 className="text-gray-700 font-medium mb-4">Benefits</h3>
          <div className="grid grid-cols-2 gap-3">
            {[
              'Visa sponsorship', 'Green card sponsorship', 'Dental insurance',
              'Health insurance', 'Vision insurance', 'AD&D insurance', 'Life insurance'
            ].map((benefit) => (
              <button
                key={benefit}
                type="button"
                onClick={() => {
                  const newBenefits = jobData.benefits.includes(benefit)
                    ? jobData.benefits.filter(b => b !== benefit)
                    : [...jobData.benefits, benefit];
                  updateJobData('benefits', newBenefits);
                }}
                className={`px-4 py-2 border rounded-lg text-sm transition-colors ${
                  jobData.benefits.includes(benefit)
                    ? 'border-blue-600 text-blue-600 bg-blue-50'
                    : 'border-gray-300 text-gray-700 hover:border-gray-400'
                }`}
              >
                + {benefit}
              </button>
            ))}
          </div>
        </div>
        
        <div>
          <h3 className="text-gray-700 font-medium mb-3">Work Authorization (optional)</h3>
          <div className="space-y-2">
            {[
              'US Citizen',
              'Green Card Holder',
              'H1B Visa',
              'L1 Visa',
              'OPT/CPT',
              'TN Visa',
              'No Sponsorship Required',
              'Will Sponsor'
            ].map((auth) => (
              <label key={auth} className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  checked={(jobData.workAuth || []).includes(auth)}
                  onChange={(e) => {
                    const currentAuth = jobData.workAuth || [];
                    const newAuth = e.target.checked
                      ? [...currentAuth, auth]
                      : currentAuth.filter(a => a !== auth);
                    updateJobData('workAuth', newAuth);
                  }}
                  className="rounded"
                />
                <span className="text-gray-700">{auth}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
      
      <div className="flex justify-between items-center mt-12">
        <button
          onClick={prevStep}
          className="flex items-center space-x-2 text-blue-600 font-medium hover:text-blue-700"
        >
          <span>←</span>
          <span>Back</span>
        </button>
        <button
          onClick={nextStep}
          className="bg-blue-600 text-white px-8 py-3 rounded-lg font-medium flex items-center space-x-2 hover:bg-blue-700"
        >
          <span>Continue</span>
          <span>→</span>
        </button>
      </div>
    </div>
  );

  const renderQualifications = () => (
    <div className="px-6 py-8">
      <div className="space-y-8">
        
        <div>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-gray-700 font-medium">What skills should candidates have?</h3>
            {jobData.jobDescription && (
              <button
                onClick={() => {
                  const parsedSkills = importJobSkills(jobData.jobDescription, parseSkillsFromJobDescription(jobData.jobDescription, jobData.jobTitle), 'required');
                  const mergedSkills = [...new Set([...jobData.skills, ...parsedSkills])].slice(0, 15);
                  updateJobData('skills', mergedSkills);
                  setNotification({
                    type: 'success',
                    message: `Extracted ${parsedSkills.length} skills from job description!`,
                    isVisible: true
                  });
                }}
                className="bg-green-600 hover:bg-green-700 text-white px-3 py-1 rounded-lg text-sm font-medium flex items-center space-x-1 transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
                <span>Extract from JD</span>
              </button>
            )}
          </div>
          
          {/* Selected Skills */}
          <div className="flex flex-wrap gap-2 mb-4">
            {jobData.skills.map((skill, index) => (
              <span key={index} className="inline-flex items-center px-3 py-1 rounded-full text-sm bg-blue-100 text-blue-800">
                {skill}
                <button 
                  type="button" 
                  onClick={() => removeSkill(skill)} 
                  className="ml-2 text-blue-600 hover:text-blue-800"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          
          {/* Skill Input with AI Suggestions */}
          <div className="relative">
            <input
              type="text"
              value={skillInput}
              onChange={handleSkillInputChange}
              onKeyPress={(e) => {
                if (e.key === 'Enter' && skillInput.trim()) {
                  e.preventDefault();
                  addSkillWithParsing(skillInput.trim());
                }
              }}
              className="w-full border border-gray-300 rounded-lg px-4 py-3 pr-10 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="Type skills (e.g. Python, React, AWS)..."
            />
            {isLoadingSkills && (
              <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                <div className="animate-spin w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full"></div>
              </div>
            )}
            {showSkillSuggestions && skillSuggestions.length > 0 && (
              <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                {skillSuggestions.map((skill, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => addSkillWithParsing(skill)}
                    className="w-full text-left px-4 py-3 hover:bg-blue-50 text-sm border-b last:border-b-0 transition-colors flex items-center justify-between group"
                  >
                    <span>{skill}</span>
                    <span className="text-xs text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity">AI</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          
          {/* AI Suggested Skills based on Job Title */}
          {(aiSuggestedSkills.length > 0 || jobData.jobTitle) && (
            <div className="mt-4">
              <p className="text-xs text-gray-500 mb-2 flex items-center gap-1">
                <svg className="w-3.5 h-3.5 text-blue-500" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" /></svg>
                AI suggested for "{jobData.jobTitle || 'your role'}"
              </p>
              <div className="flex flex-wrap gap-2">
                {(aiSuggestedSkills.length > 0 ? aiSuggestedSkills : getJobTitleDefaults(jobData.jobTitle).skills).map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => {
                      const newSkills = jobData.skills.includes(skill)
                        ? jobData.skills.filter(s => s !== skill)
                        : [...jobData.skills, skill];
                      updateJobData('skills', newSkills);
                    }}
                    className={`px-3 py-1.5 border rounded-lg text-sm transition-colors ${
                      jobData.skills.includes(skill)
                        ? 'border-blue-600 text-blue-600 bg-blue-50'
                        : 'border-gray-300 text-gray-700 hover:border-blue-400 hover:bg-blue-50'
                    }`}
                  >
                    {jobData.skills.includes(skill) ? '✓' : '+'} {skill}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Good to Have Skills Section */}
          <div className="mt-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-gray-700 font-medium">Good to Have Skills</h3>
                <p className="text-xs text-gray-400 mt-0.5">Optional skills that are a bonus but not required</p>
              </div>
              {mode === 'parse' && parsedData?.goodToHaveSkills?.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const toAdd = parsedData.goodToHaveSkills.filter((s: string) => !jobData.goodToHaveSkills.includes(s));
                    updateJobData('goodToHaveSkills', [...jobData.goodToHaveSkills, ...toAdd]);
                  }}
                  className="text-xs bg-amber-100 text-amber-700 border border-amber-300 px-3 py-1 rounded-lg hover:bg-amber-200 transition-colors"
                >
                  Import from JD ({parsedData.goodToHaveSkills.length})
                </button>
              )}
            </div>

            {/* Selected Good to Have tags */}
            <div className="flex flex-wrap gap-2 mb-3">
              {jobData.goodToHaveSkills.map((skill, index) => (
                <span key={index} className="inline-flex items-center px-3 py-1 rounded-full text-sm bg-amber-100 text-amber-800 border border-amber-200">
                  {skill}
                  <button
                    type="button"
                    onClick={() => updateJobData('goodToHaveSkills', jobData.goodToHaveSkills.filter((_, i) => i !== index))}
                    className="ml-2 text-amber-600 hover:text-amber-800"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            {/* Good to Have input */}
            <input
              type="text"
              placeholder="Type a good-to-have skill and press Enter..."
              className="w-full border border-gray-300 rounded-lg px-4 py-3 focus:ring-2 focus:ring-amber-400 focus:border-amber-400"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const val = (e.target as HTMLInputElement).value.trim();
                  if (val && !jobData.goodToHaveSkills.includes(val)) {
                    updateJobData('goodToHaveSkills', [...jobData.goodToHaveSkills, val]);
                  }
                  (e.target as HTMLInputElement).value = '';
                }
              }}
            />

            {/* JD parsed good-to-have suggestions */}
            {mode === 'parse' && parsedData?.goodToHaveSkills?.length > 0 && (
              <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                <p className="text-xs font-medium text-amber-700 mb-2">From JD — click to add:</p>
                <div className="flex flex-wrap gap-2">
                  {parsedData.goodToHaveSkills.map((skill: string) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => {
                        if (!jobData.goodToHaveSkills.includes(skill))
                          updateJobData('goodToHaveSkills', [...jobData.goodToHaveSkills, skill]);
                      }}
                      className={`px-3 py-1.5 border rounded-lg text-sm transition-colors ${
                        jobData.goodToHaveSkills.includes(skill)
                          ? 'border-amber-500 text-amber-700 bg-amber-100'
                          : 'border-amber-300 text-amber-700 hover:bg-amber-100'
                      }`}
                    >
                      {jobData.goodToHaveSkills.includes(skill) ? '✓' : '+'} {skill}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        
        <div>
          <h3 className="text-gray-700 font-medium mb-4">What education level should candidates have?</h3>
          <p className="text-gray-500 text-sm mb-4">Select all acceptable education levels</p>
          <div className="space-y-2">
            {[
              "High School Diploma",
              "Associate's Degree",
              "Bachelor's Degree",
              "Master's Degree",
              "PhD/Doctorate",
              "Professional Certification",
              "Trade School Certificate",
              "No formal education required"
            ].map((level) => {
              const currentEducation = Array.isArray(jobData.educationLevel) ? jobData.educationLevel : jobData.educationLevel ? [jobData.educationLevel] : [];
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => {
                    const newEducation = currentEducation.includes(level)
                      ? currentEducation.filter(e => e !== level)
                      : [...currentEducation, level];
                    updateJobData('educationLevel', newEducation);
                  }}
                  className={`w-full text-left px-4 py-2 border rounded-lg transition-colors ${
                    currentEducation.includes(level)
                      ? 'border-blue-600 text-blue-600 bg-blue-50'
                      : 'border-gray-300 text-gray-700 hover:border-gray-400'
                  }`}
                >
                  {currentEducation.includes(level) ? '✓' : '+'} {level}
                </button>
              );
            })}
          </div>
          {Array.isArray(jobData.educationLevel) && jobData.educationLevel.length > 0 && (
            <div className="mt-3">
              <p className="text-sm text-gray-600">Selected: {jobData.educationLevel.join(', ')}</p>
            </div>
          )}
        </div>
        
      </div>
      
      <div className="flex justify-between items-center mt-12">
        <button
          onClick={prevStep}
          className="flex items-center space-x-2 text-blue-600 font-medium hover:text-blue-700"
        >
          <span>←</span>
          <span>Back</span>
        </button>
        <button
          onClick={nextStep}
          className="bg-blue-600 text-white px-8 py-3 rounded-lg font-medium flex items-center space-x-2 hover:bg-blue-700"
        >
          <span>Continue</span>
          <span>→</span>
        </button>
      </div>
    </div>
  );

  const EditIcon = () => (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
    </svg>
  );

  // Styled JD preview — LinkedIn/Naukri style
  const JDPreview: React.FC<{ text: string }> = ({ text }) => {
    if (!text?.trim()) return null;

    const SECTION_HEADINGS = [
      'Job Summary', 'About the Company', 'What You Will Do', 'What We Are Looking For',
      'Technical Skills & Expertise', 'What Makes You Stand Out', 'Experience & Education',
      'Compensation & Benefits', 'How to Apply',
      // legacy headings (fallback / old AI output)
      'Job Responsibilities', 'Qualifications', 'Key Skill Sets', 'Behavioral Competencies',
      'Experience', 'Education', 'Employment Type', 'Benefits', 'About the Role',
      'Key Responsibilities', 'Requirements', 'What We Offer', 'About Us',
    ];

    // Split text into sections
    const lines = text.split('\n');
    type Section = { heading: string | null; lines: string[] };
    const sections: Section[] = [];
    let current: Section = { heading: null, lines: [] };

    for (const line of lines) {
      const trimmed = line.trim();
      const isHeading = SECTION_HEADINGS.some(
        h => trimmed === h || trimmed === h + ':' || trimmed.toLowerCase() === h.toLowerCase()
      );
      if (isHeading) {
        if (current.heading !== null || current.lines.some(l => l.trim())) {
          sections.push(current);
        }
        current = { heading: trimmed.replace(/:$/, ''), lines: [] };
      } else {
        current.lines.push(line);
      }
    }
    if (current.heading !== null || current.lines.some(l => l.trim())) {
      sections.push(current);
    }

    const renderLines = (sectionLines: string[]) =>
      sectionLines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const isBullet = /^[-\u2022\u2013\*]\s+/.test(trimmed);
        const content = isBullet ? trimmed.replace(/^[-\u2022\u2013\*]\s+/, '') : trimmed;
        if (isBullet) {
          return (
            <li key={i} className="flex items-start gap-2 text-gray-700 text-sm leading-relaxed">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-blue-400 flex-shrink-0" />
              <span>{content}</span>
            </li>
          );
        }
        return <p key={i} className="text-gray-700 text-sm leading-relaxed">{content}</p>;
      }).filter(Boolean);

    return (
      <div className="bg-white">
        {/* Header bar */}
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 rounded-xl px-6 py-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/20 flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div>
              <p className="text-white font-semibold text-base">{jobData.jobTitle || 'Job Description'}</p>
              <p className="text-blue-100 text-xs">{[jobData.companyName, jobData.jobLocation].filter(Boolean).join(' • ')}</p>
            </div>
          </div>
        </div>

        {/* Sections — no boxes, just headings + content */}
        <div className="space-y-7">
          {sections.map((section, si) => {
            const hasContent = section.lines.some(l => l.trim());
            if (!hasContent && !section.heading) return null;
            const hasBullets = section.lines.some(l => /^[-\u2022\u2013\*]\s+/.test(l.trim()));
            return (
              <div key={si}>
                {section.heading && (
                  <h3 className={`font-semibold text-sm uppercase tracking-wide text-gray-800 mb-3 pb-1.5 border-b border-gray-100`}>
                    {section.heading}
                  </h3>
                )}
                {hasContent && (
                  hasBullets ? (
                    <ul className="space-y-2">
                      {renderLines(section.lines)}
                    </ul>
                  ) : (
                    <div className="space-y-1.5">{renderLines(section.lines)}</div>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderJobDescription = () => (
    <div className="px-6 py-8">
      <div className="space-y-6">
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="block text-gray-700 font-medium">Job description *</label>
            {isGeneratingDescription && (
              <span className="text-blue-600 text-sm flex items-center gap-2">
                <div className="animate-spin w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full"></div>
                Generating with AI...
              </span>
            )}
          </div>
          <p className="text-gray-500 text-sm mb-4">{hasImportedDescription
            ? 'Edit your uploaded description or preview its formatting before publishing.'
            : 'Edit the job description below or view the formatted preview.'}</p>

          {/* Tabs: Edit / Preview */}
          <>
            <div className="flex border-b border-gray-200 mb-4">
              <button
                type="button"
                onClick={() => setJdTab('edit')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  jdTab === 'edit'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <Pencil className="w-4 h-4 inline mr-1" /> Edit
              </button>
              <button
                type="button"
                onClick={() => setJdTab('preview')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  jdTab === 'preview'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <Eye className="w-4 h-4 inline mr-1" /> Preview
              </button>
            </div>

            {jdTab === 'edit' ? (
              <textarea
                value={jobData.jobDescription}
                onChange={(e) => updateJobData('jobDescription', e.target.value)}
                placeholder="Enter job description here..."
                className="w-full p-4 min-h-[400px] resize-y border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-mono text-sm leading-relaxed"
              />
            ) : (
              <div className="min-h-[400px]">
                {jobData.jobDescription ? (
                  <JDPreview text={jobData.jobDescription} />
                ) : (
                  <div className="flex flex-col items-center justify-center h-64 text-gray-400 border-2 border-dashed border-gray-200 rounded-xl">
                    <svg className="w-10 h-10 mb-3 text-gray-300" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <p className="text-sm">No description yet. Generate one with AI or switch to Edit tab.</p>
                  </div>
                )}
              </div>
            )}
          </>
        </div>
        
        {/* Key Responsibilities Section */}
        <div>
          <label className="block text-gray-900 font-bold text-base mb-1">Key Responsibilities</label>
          <p className="text-gray-500 text-sm mb-4">List the main responsibilities for this role (one per line)</p>
          
          <div className="space-y-2">
            {jobData.responsibilities.map((responsibility, index) => (
              <div key={index} className="flex items-center space-x-2">
                <span className="text-gray-800 font-bold text-lg select-none flex-shrink-0">•</span>
                <input
                  type="text"
                  value={responsibility}
                  onChange={(e) => {
                    const newResponsibilities = [...jobData.responsibilities];
                    newResponsibilities[index] = e.target.value;
                    updateJobData('responsibilities', newResponsibilities);
                  }}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  placeholder="e.g., Develop and maintain web applications"
                />
                <button
                  onClick={() => {
                    const newResponsibilities = jobData.responsibilities.filter((_, i) => i !== index);
                    updateJobData('responsibilities', newResponsibilities);
                  }}
                  className="text-red-600 hover:text-red-800 p-2"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              onClick={() => {
                updateJobData('responsibilities', [...jobData.responsibilities, '']);
              }}
              className="text-blue-600 hover:text-blue-800 text-sm font-medium flex items-center space-x-1"
            >
              <span>+</span>
              <span>Add Responsibility</span>
            </button>
          </div>
        </div>
        
        {/* Requirements Section */}
        <div>
          <label className="block text-gray-900 font-bold text-base mb-1">Requirements</label>
          <p className="text-gray-500 text-sm mb-4">List the key requirements for this role (one per line)</p>
          
          <div className="space-y-2">
            {jobData.requirements.map((requirement, index) => (
              <div key={index} className="flex items-center space-x-2">
                <span className="text-gray-800 font-bold text-lg select-none flex-shrink-0">•</span>
                <input
                  type="text"
                  value={requirement}
                  onChange={(e) => {
                    const newRequirements = [...jobData.requirements];
                    newRequirements[index] = e.target.value;
                    updateJobData('requirements', newRequirements);
                  }}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  placeholder="e.g., Bachelor's degree in Computer Science"
                />
                <button
                  onClick={() => {
                    const newRequirements = jobData.requirements.filter((_, i) => i !== index);
                    updateJobData('requirements', newRequirements);
                  }}
                  className="text-red-600 hover:text-red-800 p-2"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              onClick={() => {
                updateJobData('requirements', [...jobData.requirements, '']);
              }}
              className="text-blue-600 hover:text-blue-800 text-sm font-medium flex items-center space-x-1"
            >
              <span>+</span>
              <span>Add Requirement</span>
            </button>
          </div>
        </div>
        
        <div className="flex justify-end mt-4">
          <button
            type="button"
            onClick={() => {
              if (hasImportedDescription) {
                const formatted = jobData.jobDescription
                  .replace(/\r\n?/g, '\n')
                  .split('\n').map(line => line.trimEnd()).join('\n')
                  .replace(/\n{3,}/g, '\n\n').trim();
                updateJobData('jobDescription', formatted);
                setJdTab('preview');
                return;
              }
              // Clear stale JD/responsibilities/requirements before regenerating for current title
              setJobData(prev => ({ ...prev, jobDescription: '', responsibilities: [], requirements: [] }));
              setTimeout(() => generateJobDescription(jobData.jobTitle, true), 50);
            }}
            disabled={isGeneratingDescription || (hasImportedDescription ? !jobData.jobDescription.trim() : !jobData.jobTitle)}
            className="bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center space-x-2 transition-colors"
          >
            {isGeneratingDescription ? (
              <>
                <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full"></div>
                <span>Generating...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" /></svg>
                <span>{hasImportedDescription ? 'Format description' : 'Regenerate with AI'}</span>
              </>
            )}
          </button>
        </div>
      </div>
      
      <div className="flex justify-between items-center mt-12">
        <button
          onClick={prevStep}
          className="flex items-center space-x-2 text-blue-600 font-medium hover:text-blue-700"
        >
          <span>←</span>
          <span>Back</span>
        </button>
        <button
          onClick={nextStep}
          disabled={isGeneratingDescription}
          className="bg-blue-600 text-white px-8 py-3 rounded-lg font-medium flex items-center space-x-2 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isGeneratingDescription ? (
            <>
              <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
              <span>Generating JD...</span>
            </>
          ) : (
            <>
              <span>Continue</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  const renderStep7 = () => {
    const bannerUrl = jobData.jobHeaderImage || getCategoryBanner(jobData.jobCategory) || 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800&h=400&fit=crop';
    const bannerOptions = getCategoryBannerOptions(jobData.jobCategory);

    return (
    <div className="px-6 py-8">
      {/* Banner preview */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700">Job Banner</span>
          <button type="button" onClick={() => setShowBannerPicker(true)}
            className="flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 font-medium">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
            </svg>
            Change Banner
          </button>
        </div>
        <div className="relative h-36 rounded-lg overflow-hidden bg-gray-900">
          <img key={bannerUrl} src={resolveJobBannerUrl(bannerUrl)} alt="Job banner" className="w-full h-full object-cover opacity-80"
            hidden={failedPreviewBanner === bannerUrl}
            onError={() => setFailedPreviewBanner(bannerUrl)} />
          {failedPreviewBanner === bannerUrl && (
            <p role="alert" className="absolute inset-0 z-10 grid place-items-center px-4 text-sm text-white">Banner unavailable. Use Change Banner to replace it.</p>
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-blue-900/40 to-purple-900/30" />
        </div>
      </div>

      {/* Banner picker modal */}
      {showBannerPicker && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b">
              <h3 className="font-semibold text-gray-900">Choose Banner Image</h3>
              <button onClick={() => setShowBannerPicker(false)} className="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
            </div>
            {/* Scrollable body: preset grid + custom uploader */}
            <div className="overflow-y-auto flex-1 min-h-0">
              {/* Preset banners */}
              {bannerOptions.length > 0 && (
                <div className="px-5 pt-4 pb-3">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Preset Banners</p>
                  <div className="grid grid-cols-2 gap-3">
                    {bannerOptions.map((url) => (
                      <button key={url} type="button" onClick={() => handleDefaultBannerSelect(url)}
                        className={`relative h-24 rounded-lg overflow-hidden border-2 transition-all ${bannerUrl === url ? 'border-blue-600 ring-2 ring-blue-300' : 'border-transparent hover:border-blue-400'}`}>
                        <img src={url} alt="banner" className="w-full h-full object-cover" />
                        {bannerUrl === url && (
                          <div className="absolute inset-0 bg-blue-600/20 flex items-center justify-center">
                            <svg className="w-8 h-8 text-white drop-shadow" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Custom upload / URL */}
              <div className="px-5 py-4 border-t border-gray-100">
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Custom Banner</p>
                <JobBannerUploader
                  currentBanner={bannerType === 'uploaded' ? jobData.jobHeaderImage : ''}
                  onChange={handleUploadedBanner}
                  onRemove={handleUploadRemove}
                />
              </div>
            </div>

            {/* Sticky footer */}
            <div className="shrink-0 px-5 py-3 border-t border-gray-200 bg-white flex items-center justify-between gap-3">
              <span className="text-xs text-gray-400">
                {bannerType === 'uploaded' ? '✓ Custom banner selected' : 'Select a preset or upload a custom banner'}
              </span>
              <button
                type="button"
                onClick={() => setShowBannerPicker(false)}
                className="px-5 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-gray-800 mb-6">Job details</h2>
          
          <div className="space-y-4">
            <div className="flex justify-between items-center py-3 border-b border-gray-200">
              <span className="text-gray-600">Job title</span>
              <div className="flex items-center space-x-2">
                <span className="text-gray-800">{jobData.jobTitle}</span>
                <button onClick={() => setCurrentStep(1)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
              </div>
            </div>
            
            <div className="flex justify-between items-center py-3 border-b border-gray-200">
              <span className="text-gray-600">Company for this job</span>
              <span className="text-gray-800">{jobData.companyName}</span>
            </div>
            <div className="flex justify-between items-center py-3 border-b border-gray-200">
              <span className="text-gray-600">Experience</span>
              <div className="flex items-center gap-2">
                <span className="text-gray-800">{jobData.experienceRange || 'Not specified'}</span>
                <button type="button" aria-label="Edit experience" onClick={() => setCurrentStep(1)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
              </div>
            </div>
            
            {/* Only show number of openings if it's actually set and not 0 */}
            {jobData.numberOfPeople > 0 && (
              <div className="flex justify-between items-center py-3 border-b border-gray-200">
                <span className="text-gray-600">Number of openings</span>
                <div className="flex items-center space-x-2">
                  <span className="text-gray-800">{jobData.numberOfPeople}</span>
                  <button onClick={() => setCurrentStep(1)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
                </div>
              </div>
            )}
            
            <div className="flex justify-between items-center py-3 border-b border-gray-200">
              <span className="text-gray-600">Country and language</span>
              <div className="flex items-center space-x-2">
                <div>
                  <div className="text-gray-800">{jobData.country}</div>
                  <div className="text-gray-800">{Array.isArray(jobData.language) ? jobData.language.join(', ') : jobData.language}</div>
                </div>
                <button onClick={() => setCurrentStep(1)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
              </div>
            </div>
            
            <div className="flex justify-between items-center py-3 border-b border-gray-200">
              <span className="text-gray-600">Location</span>
              <div className="flex items-center space-x-2">
                <span className="text-gray-800">{jobData.jobLocation}</span>
                <button onClick={() => setCurrentStep(1)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
              </div>
            </div>
            
            <div className="flex justify-between items-center py-3 border-b border-gray-200">
              <span className="text-gray-600">Job type</span>
              <div className="flex items-center space-x-2">
                <span className="text-gray-800">{Array.isArray(jobData.jobType) ? jobData.jobType.join(', ') : jobData.jobType}</span>
                <button onClick={() => setCurrentStep(3)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
              </div>
            </div>
            
            {/* Only show pay if user actually modified salary values */}
            {jobPay && (
              <div className="flex justify-between items-center py-3 border-b border-gray-200">
                <span className="text-gray-600">Pay</span>
                <div className="flex items-center space-x-2">
                  <span className="text-gray-800">
                    {jobPay.label}
                  </span>
                  <button onClick={() => setCurrentStep(4)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
                </div>
              </div>
            )}
            
            {/* Only show benefits if any are selected */}
            {jobData.benefits.length > 0 && (
              <div className="flex justify-between items-center py-3 border-b border-gray-200">
                <span className="text-gray-600">Benefits</span>
                <div className="flex items-center space-x-2">
                  <span className="text-gray-800">{jobData.benefits.join(', ')}</span>
                  <button onClick={() => setCurrentStep(4)} className="text-blue-600 hover:text-blue-700"><EditIcon /></button>
                </div>
              </div>
            )}
            
            <div className="flex justify-between items-start py-3">
              <span className="text-gray-600">Job description</span>
              <div className="flex items-start space-x-2 max-w-md">
                <div>
                  <div className="font-medium text-gray-800 mb-2">Overview</div>
                  {(() => {
                    const jd = (jobData.jobDescription || '').trim();
                    if (!jd) return (
                      <span className="text-orange-500 text-sm cursor-pointer" onClick={() => setCurrentStep(6)}>
                        No description — click Edit to add one
                      </span>
                    );
                    const preview = jd.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\n+/g, ' ').trim();
                    return (
                      <p className="text-gray-600 text-sm">
                        {preview.length > 200 ? preview.substring(0, 200) + '...' : preview}
                      </p>
                    );
                  })()}
                </div>
                <button onClick={() => setCurrentStep(6)} className="text-blue-600 mt-1 hover:text-blue-700 flex-shrink-0"><EditIcon /></button>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      {showScreening && <ScreeningEditor jobTitle={jobData.jobTitle} initial={screeningQuestions} action={isEditMode ? 'Update job' : 'Publish job'}
        onClose={() => setShowScreening(false)} onPublish={questions => {
          setScreeningQuestions(questions);
          setShowScreening(false);
          void handleSubmit(questions);
        }} />}
      <div className="flex justify-between items-center mt-12">
        <button
          onClick={prevStep}
          className="flex items-center space-x-2 text-blue-600 font-medium hover:text-blue-700"
        >
          <span>←</span>
          <span>Back</span>
        </button>
        <button
          onClick={() => setShowScreening(true)}
          className="bg-blue-600 text-white px-8 py-3 rounded-lg font-medium hover:bg-blue-700"
        >
          Continue to screening questions
        </button>
      </div>
    </div>
    );
  };

  const handleSubmit = async (questions: ScreeningQuestion[]) => {
    if (!Number.isSafeInteger(jobData.numberOfPeople) || jobData.numberOfPeople < 0) {
      setNotification({ type: 'error', message: 'Enter a whole number of openings or leave it blank', isVisible: true });
      setCurrentStep(1);
      return;
    }
    // Check if user is logged in
    if (!user || !user.email) {
      setNotification({ type: 'error', message: 'You must be logged in to post a job', isVisible: true });
      return;
    }

    // Pre-submit field validation — catch missing required fields before hitting API
    if (!jobData.jobTitle?.trim()) {
      setNotification({ type: 'error', message: 'Job title is required', isVisible: true });
      setCurrentStep(1);
      return;
    }
    if (!jobData.jobLocation?.trim()) {
      setNotification({ type: 'error', message: 'Job location is required', isVisible: true });
      setCurrentStep(3);
      return;
    }
    if (!jobData.jobDescription?.trim() && !(Array.isArray(jobData.responsibilities) && jobData.responsibilities.filter(Boolean).length > 0)) {
      setNotification({ type: 'error', message: 'Job description is required. Please go to Step 6 and generate or write a description.', isVisible: true });
      setCurrentStep(6);
      return;
    }
    if (hasImportedDescription && jobData.jobDescription.trim().length > 5000) {
      setNotification({ type: 'error', message: 'Shorten the job description to 5,000 characters before publishing.', isVisible: true });
      setCurrentStep(6);
      return;
    }

    // Let an already-started autosave finish before the final explicit save,
    // and cancel a pending debounce so an older payload cannot overwrite it.
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    if (autoSaveRequest.current) await autoSaveRequest.current;

    // Validate salary range: max must not be lower than min
    if (salaryModified && jobData.payType === 'Range' && jobData.minSalary && jobData.maxSalary) {
      const minNum = parseSalaryNumber(jobData.minSalary);
      const maxNum = parseSalaryNumber(jobData.maxSalary);
      if (maxNum > 500000000) {
        setNotification({ type: 'error', message: 'Maximum salary cannot exceed ₹50 Crore. Use format like 8L, 25L, or 1Cr.', isVisible: true });
        setCurrentStep(4);
        return;
      }
      if (minNum > 0 && maxNum > 0 && maxNum < minNum) {
        setNotification({
          type: 'error',
          message: 'Maximum salary must be greater than or equal to the minimum salary',
          isVisible: true
        });
        setCurrentStep(4);
        return;
      }
    }

    // Get proper company logo - use logoUtils for special cases (Nambikkai, Trinity, etc.)
    const logoUrl = getCompanyLogo(jobData.companyName) || jobData.companyLogo || '';
    const companyTagline = (jobData.companyTagline || user?.tagline || '').trim();
    
    // Use the uploaded banner URL directly, or fall back to category default
    const finalBannerImage = jobData.jobHeaderImage || getCategoryBanner(jobData.jobCategory) || 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800&h=400&fit=crop';
    console.log('Final banner image being sent:', finalBannerImage);
    
    // Format arrays as JSON arrays for backend processing
    const formatArrayField = (field: any): any[] => {
      if (Array.isArray(field)) {
        return field.filter(item => item && item.trim && item.trim() !== '');
      }
      if (field && typeof field === 'string' && field.trim() !== '') {
        return [field.trim()];
      }
      return [];
    };

    // Build comprehensive job description
    const buildJobDescription = (): string => {
      const base = (jobData.jobDescription || '').trim();
      // Always use the base description if it exists — regardless of format
      if (base) return base.length <= 5000 ? base : base.slice(0, base.lastIndexOf('.', 5000) + 1 || 5000).trim();
      // Fallback: build from responsibilities + requirements if no base JD
      const respItems = (Array.isArray(jobData.responsibilities) ? jobData.responsibilities : []).filter(Boolean);
      const reqItems = (Array.isArray(jobData.requirements) ? jobData.requirements : []).filter(Boolean);
      let full = '';
      if (respItems.length > 0) full += 'Key Responsibilities\n' + respItems.map(r => '\u2022 ' + r).join('\n') + '\n\n';
      if (reqItems.length > 0) full += 'Requirements\n' + reqItems.map(r => '\u2022 ' + r).join('\n');
      return full.trim().length <= 5000 ? full.trim() : full.trim().slice(0, full.trim().lastIndexOf('.', 5000) + 1 || 5000).trim();
    };

    // Map locationType -> workSetting ENUM ('Remote' | 'Hybrid' | 'On-site')
    const mapWorkSetting = (lt: string): string => {
      const v = (lt || '').toLowerCase();
      if (v === 'remote') return 'Remote';
      if (v === 'hybrid') return 'Hybrid';
      return 'On-site';
    };

    const jobPostData = {
      jobTitle: jobData.jobTitle,
      company: jobData.companyName || user?.companyName || '',
      companyName: jobData.companyName || user?.companyName || '',
      companyLogo: logoUrl,
      companyTagline,
      companySlogan: companyTagline,
      tagline: companyTagline,
      location: jobData.jobLocation,
      jobLocation: jobData.jobLocation,
      jobType: formatArrayField(jobData.jobType),
      type: formatArrayField(jobData.jobType)[0] || 'Full-time',
      description: buildJobDescription(),
      jobDescription: buildJobDescription(),
      responsibilities: (Array.isArray(jobData.responsibilities) ? jobData.responsibilities.filter(Boolean) : []).join('\n'),
      requirements: (Array.isArray(jobData.requirements) ? jobData.requirements.filter(Boolean) : []).join('\n'),
      skills: formatArrayField(jobData.skills),
      goodToHaveSkills: formatArrayField(jobData.goodToHaveSkills),
      experienceRange: jobData.experienceRange || '',
      ...(jobPay && {
        salary: {
          min: jobPay.min,
          max: jobPay.max,
          currency: normalizeCurrencyCode(jobData.currency),
          period: jobData.payRate === 'per year' ? 'yearly' : jobData.payRate === 'per month' ? 'monthly' : 'hourly'
        },
        salaryMin: jobPay.min,
        salaryMax: jobPay.max,
        currency: normalizeCurrencyCode(jobData.currency),
        payRate: jobData.payRate,
        payType: jobData.payType
      }),
      benefits: formatArrayField(jobData.benefits),
      postedBy: user.email,
      postedByEmail: user.email,
      employerEmail: getEffectiveEmployerEmail(),
      employerName: user.name,
      employerCompany: user?.companyName || jobData.companyName || '',
      employerId: user.employerId || 'EID0001',
      companyId: jobData.companyId || undefined,
      positionId: generatePositionId(jobData.companyName || user?.companyName || ''),
      jobCategory: jobData.jobCategory || '',
      locationType: jobData.locationType || '',
      workSetting: mapWorkSetting(jobData.locationType),
      language: Array.isArray(jobData.language) ? jobData.language : jobData.language ? [jobData.language] : [],
      languages: Array.isArray(jobData.language) ? jobData.language : jobData.language ? [jobData.language] : [],
      country: jobData.country || '',
      urgentNote: jobData.urgentNote?.trim() || '',
      nationalityRestriction: jobData.nationalityRestriction || '',
      jobHeaderImage: finalBannerImage,
      postingDetails: {
        ...jobData,
        screeningQuestions: questions,
        currency: normalizeCurrencyCode(jobData.currency),
      }
    };
    
    console.log('Posting job for user:', user.email);
    console.log('description length:', jobPostData.description?.length, '| first 100:', jobPostData.description?.slice(0, 100));
    console.log('location:', jobPostData.location, '| jobType:', jobPostData.jobType, '| workSetting:', jobPostData.workSetting);
    
    try {
      const url = isEditMode ? `${API_ENDPOINTS.JOBS}/${editJobId}` : API_ENDPOINTS.JOBS;
      const method = isEditMode ? 'PUT' : 'POST';

      const response = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(jobPostData)
      });
      
      if (response.ok) {
        const result = await response.json();
        discardDraft.current = true;
        localStorage.removeItem(draftStorageKey);
        sessionStorage.removeItem('editJobData');
        localStorage.removeItem('editJobData');
        setNotification({
          type: 'success',
          message: isEditMode ? 'Job updated successfully!' : 'Job posted successfully!',
          isVisible: true
        });
        
        // Trigger event to refresh latest jobs
        window.dispatchEvent(new CustomEvent('jobPosted', { detail: result }));
        
        // Also dispatch a storage event for cross-tab communication
        localStorage.setItem('lastJobPosted', JSON.stringify({
          jobId: result._id || result.id,
          timestamp: new Date().toISOString(),
          postedBy: user.email
        }));
        
        // Clear the form
        setJobData({
          jobTitle: '',
          locationType: 'In person',
          jobLocation: '',
          expandCandidateSearch: false,
          experienceRange: '',
          noticePeriod: '',
          urgentNote: '',
          nationalityRestriction: '',
          country: '',
          language: '',
          jobCategory: '',
          priority: 'Medium',
          clientName: '',
          jobCode: '', // Backend will generate this
          reportingManager: '',
          hiringTimeline: '',
          numberOfPeople: 0,
          workAuth: [],
          jobType: [], // Ensure this is an array
          payType: 'Range',
          minSalary: '',
          maxSalary: '',
          payRate: 'per year',
          currency: 'INR',
          benefits: [],
          jobDescription: '',
          responsibilities: [],
          requirements: [],
          skills: [],
          goodToHaveSkills: [],
          educationLevel: "Bachelor's degree",
          certifications: [],
          companyName: user?.companyName || user?.company || '',
          companyLogo: '',
          companyId: '',
          companyTagline: '',
          jobHeaderImage: ''
        });
        setCurrentStep(1);
        
        // Navigate back appropriately
        setTimeout(() => {
          onNavigate(isEditMode ? 'job-management' : 'job-listings');
        }, 2000);
      } else {
        const errorText = await response.text();
        console.error('Job posting failed with status:', response.status);

        if (response.status === 401) {
          setNotification({
            type: 'error',
            message: 'Session expired. Please log out and log back in, then try again.',
            isVisible: true
          });
          return;
        }

        let errorMessage = 'Failed to post job';
        if (!errorText || errorText.trim() === '') {
          errorMessage = `Backend server error (${response.status}). Please check if the backend server is running.`;
        } else {
          try {
            const errorJson = JSON.parse(errorText);
            console.error('Backend 400 error detail:', errorJson);
            if (errorJson.errors && Array.isArray(errorJson.errors)) {
              // express-validator returns { errors: [{msg, path}] }
              errorMessage = errorJson.errors.map((e: any) => `${e.path}: ${e.msg}`).join(', ');
            } else {
              errorMessage = errorJson.error || errorJson.message || JSON.stringify(errorJson);
            }
          } catch {
            errorMessage = errorText || errorMessage;
          }
        }
        setNotification({ type: 'error', message: `Job posting failed: ${errorMessage}`, isVisible: true });
      }
    } catch (error) {
      console.error('Error posting job:', error);
      setNotification({
        type: 'error',
        message: 'Error posting job. Please check if the backend server is running.',
        isVisible: true
      });
    }
  };

  return (
    <>
      <Notification
        type={notification.type}
        message={notification.message}
        isVisible={notification.isVisible}
        onClose={() => setNotification({ ...notification, isVisible: false })}
      />
      
      
      <div className="employer-content-page min-h-screen bg-white">
        {/* Step heading and progress */}
        <div className="job-posting-step-header">
          <div className="job-posting-step-container">
            {/* Progress Bar */}
            <div className="job-posting-progress">
              <div className="flex items-center justify-between text-sm text-gray-500 mb-2">
                <span>Step {currentStep === 1 ? 1 : currentStep === 3 ? 2 : currentStep === 4 ? 3 : currentStep === 5 ? 4 : currentStep === 6 ? 5 : 6} of 6</span>
                <span>{Math.round(((currentStep === 1 ? 1 : currentStep === 3 ? 2 : currentStep === 4 ? 3 : currentStep === 5 ? 4 : currentStep === 6 ? 5 : 6) / 6) * 100)}% Complete</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div 
                  className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${((currentStep === 1 ? 1 : currentStep === 3 ? 2 : currentStep === 4 ? 3 : currentStep === 5 ? 4 : currentStep === 6 ? 5 : 6) / 6) * 100}%` }}
                ></div>
              </div>
            </div>
            
            <div className="job-posting-step-title">
              <button type="button" onClick={() => onNavigate('job-management')} className="job-posting-exit">Back to job management</button>
              <h1 className="text-3xl font-bold text-gray-800">
                {currentStep === 1 && (mode === 'parse' ? 'Review Parsed Job' : 'Add job basics')}
                {currentStep === 3 && 'Add job details'}
                {currentStep === 4 && 'Add pay and benefits'}
                {currentStep === 5 && 'Qualifications'}
                {currentStep === 6 && 'Describe the job'}
                {currentStep === 7 && 'Review'}
              </h1>
              <p>{currentStep === 1 ? 'Start with the role, location and experience requirements.' : currentStep === 3 ? 'Define the employment type and how candidates will work.' : currentStep === 4 ? 'Help candidates understand the compensation and benefits.' : currentStep === 5 ? 'Set the skills and qualifications needed for this role.' : currentStep === 6 ? 'Give candidates a clear picture of the role and responsibilities.' : 'Check your job details before publishing.'}</p>
              <p className="mt-2 text-xs text-gray-500" aria-live="polite">
                {isEditMode
                  ? autoSaveStatus === 'saving' ? 'Saving changes…' : autoSaveStatus === 'error' ? 'Autosave failed. Your draft is saved in this browser; use Update Job to retry.' : 'Changes saved automatically'
                  : 'Draft saved automatically in this browser'}
              </p>
              {currentStep === 1 && parsedData && (
                <span className="text-sm text-green-600 ml-2">AI Parsed</span>
              )}
            </div>
          </div>
        </div>
        
        {/* Step Content */}
        <div className="flex flex-col lg:flex-row max-w-6xl mx-auto">
          {/* Main Content */}
          <div className="flex-1 min-w-0">
            {currentStep === 1 && renderStep1()}
            {currentStep === 3 && renderStep3()}
            {currentStep === 4 && renderStep4()}
            {currentStep === 5 && renderQualifications()}
            {currentStep === 6 && renderJobDescription()}
            {currentStep === 7 && renderStep7()}
          </div>
          
          {/* Sidebar with Tips */}
          <div className="hidden lg:block w-80 bg-gray-50 border-l border-gray-200 p-6">
            <div className="job-posting-guidance">
              <h3 className="text-lg font-semibold text-gray-800 mb-4">Tips & Help</h3>
              
              {currentStep === 1 && (
                <div className="space-y-4">
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Job Title Tips</h4>
                    <p className="text-sm text-gray-600">Use specific, clear job titles. Avoid internal jargon or abbreviations.</p>
                  </div>
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Location Best Practices</h4>
                    <p className="text-sm text-gray-600">Be specific about location requirements. Remote work attracts 3x more candidates.</p>
                  </div>
                </div>
              )}
              
              {currentStep === 3 && (
                <div className="space-y-4">
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Job Type Impact</h4>
                    <p className="text-sm text-gray-600">Full-time positions get 40% more applications than part-time roles.</p>
                  </div>
                </div>
              )}
              
              {currentStep === 4 && (
                <div className="space-y-4">
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Salary Transparency</h4>
                    <p className="text-sm text-gray-600">Jobs with salary ranges get 30% more applications and higher quality candidates.</p>
                  </div>
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Benefits Matter</h4>
                    <p className="text-sm text-gray-600">Health insurance and visa sponsorship are top priorities for candidates.</p>
                  </div>
                </div>
              )}
              
              {currentStep === 5 && (
                <div className="space-y-4">
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Skills Selection</h4>
                    <p className="text-sm text-gray-600">List 5-8 key skills. Too many requirements can discourage qualified candidates.</p>
                  </div>
                </div>
              )}
              
              {currentStep === 6 && (
                <div className="space-y-4">
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Description Length</h4>
                    <p className="text-sm text-gray-600">Optimal job descriptions are 300-600 words. Too long descriptions reduce applications by 25%.</p>
                  </div>
                </div>
              )}
              
              {currentStep === 7 && (
                <div className="space-y-4">
                  <div className="bg-white p-4 rounded-lg border">
                    <h4 className="font-medium text-gray-800 mb-2">Final Check</h4>
                    <p className="text-sm text-gray-600">Review all details carefully. You can edit the job after posting.</p>
                  </div>
                </div>
              )}
              
              {/* Quick Stats */}
              <div className="mt-6 bg-blue-50 p-4 rounded-lg border border-blue-200">
                <h4 className="font-medium text-blue-800 mb-2">Quick Stats</h4>
                <div className="space-y-2 text-sm text-blue-700">
                  <div className="flex items-start gap-2"><span className="text-blue-500 mt-1">&bull;</span> Average time to hire: 23 days</div>
                  <div className="flex items-start gap-2"><span className="text-blue-500 mt-1">&bull;</span> Jobs with salary: +30% applications</div>
                  <div className="flex items-start gap-2"><span className="text-blue-500 mt-1">&bull;</span> Remote jobs: +200% reach</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default JobPostingPage;
