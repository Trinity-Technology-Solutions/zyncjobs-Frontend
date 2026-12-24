type Accomplishment = string | { name?: string; description?: string };

export interface ParsedResume {
  profile: {
    name: string;
    email: string;
    phone: string;
    location: string;
    url?: string;
    address?: { city: string; state: string; country: string; postal_code: string; full_address: string };
  };
  skills: { featuredSkills: { skill: string }[] };
  workExperiences: { jobTitle: string; company: string; location?: string; date: string; descriptions: string[] }[];
  educations: { degree: string; school: string; date: string; gpa?: string; descriptions?: string[] }[];
  projects?: { name: string; date?: string; descriptions?: string[]; description?: string }[];
  competitions?: Accomplishment[];
  awards?: Accomplishment[];
  workshops?: Accomplishment[];
  publications?: Accomplishment[];
  academicAchievements?: Accomplishment[];
  certifications?: { name: string; provider: string; date: string }[];
  softSkills?: string[];
  tools?: string[];
  summary?: string;
}

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
import { apiFetch } from '../../api/apiFetch';
import { getCached, setCached, cacheKey } from '../../services/aiCache';

const RESUME_CACHE_TTL = 30 * 60 * 1000;

async function hashText(text: string): Promise<string> {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ─── Known institution keywords ───────────────────────────────────────────────
const INSTITUTION_KEYWORDS = /\b(university|college|institute|school|academy|polytechnic|iit|nit|licet|loyola|icam|matriculation|higher secondary|secondary)\b/i;

// ─── Known degree keywords ────────────────────────────────────────────────────
const DEGREE_KEYWORDS = /\b(b\.?tech|b\.?e|b\.?sc|b\.?com|b\.?a|m\.?tech|m\.?e|m\.?sc|mba|m\.?a|ph\.?d|bachelor|master|diploma|sslc|hsc|10th|12th|standard)\b/i;
const SCHOOL_LEVEL_LABEL = /\b(sslc|hsc|10th|12th|class\s*(?:x|xii|10|12)|higher secondary education|secondary education)\b/i;

function normalizeEducationEntry(entry: ParsedResume['educations'][number]): ParsedResume['educations'][number] {
  let degree = String(entry.degree || '').replace(/\s+/g, ' ').trim();
  let school = String(entry.school || '').replace(/\s+/g, ' ').trim();
  if (/^(institution needs review|institution|school|college|university|unknown|n\/?a)$/i.test(school)) school = '';
  // AI sometimes combines a school credential and the school name in `degree`,
  // e.g. "Grade / Class: HSC) Zion Matriculation". Split that back into fields.
  const schoolCredential = degree.match(/^(?:grade\s*\/?\s*class\s*:\s*)?(HSC|SSLC|SSC|10th|12th|class\s*XII|class\s*X|higher secondary(?: education)?|secondary education)\b/i);
  if (schoolCredential) {
    const tail = degree.slice(schoolCredential[0].length).replace(/^[\s):|,;\-]+|[\s(|,;\-]+$/g, '').trim();
    degree = schoolCredential[1].replace(/\s+/g, ' ').trim();
    if (!school && tail && !/^(?:hsc|sslc|ssc|10th|12th|class\s*(?:x|xii|10|12))$/i.test(tail)) school = tail;
  }
  // AI extraction can attach the tail of an adjacent experience bullet to a degree.
  // Keep the actual credential from its first recognized degree/class keyword.
  const degreeMatch = degree.match(DEGREE_KEYWORDS);
  if (degreeMatch?.index && degreeMatch.index > 0) degree = degree.slice(degreeMatch.index).trim().replace(/^[|,:;\-–]+\s*/, '');
  if (!degree && SCHOOL_LEVEL_LABEL.test(school)) degree = school;
  // Some AI responses put the school-level credential in the institution field.
  if (SCHOOL_LEVEL_LABEL.test(school) && !INSTITUTION_KEYWORDS.test(school.replace(SCHOOL_LEVEL_LABEL, '').trim())) {
    if (!degree) degree = school;
    school = '';
  }
  degree = degree
    .replace(/\b(?:large[- ]scale|successfully|responsible for|proven ability|developed|worked on)\b.*?(?=\b(?:b\.?tech|b\.?e|b\.?sc|b\.?com|bachelor|master|mba|m\.?tech|m\.?sc|hsc|sslc|10th|12th|class\s*(?:x|xii|10|12))\b)/i, '')
    .replace(/[|,:;\-–]+\s*$/, '')
    .trim();
  if (/^(school|college|university|institution|higher secondary school|secondary school)$/i.test(school)) school = '';
  return {
    ...entry,
    degree,
    school,
    date: String(entry.date || '').trim(),
    gpa: entry.gpa == null ? undefined : String(entry.gpa).trim(),
  };
}

function normalizeEducationList(entries: ParsedResume['educations']): ParsedResume['educations'] {
  const normalized = entries.map(normalizeEducationEntry).filter(entry => entry.school.length > 2 || entry.degree.length > 1);
  // Drop duplicate generic school rows when the same credential is already paired
  // with a named school. This commonly occurs when OCR/AI returns both labels.
  return normalized.filter((entry, index) => {
    const genericSchool = !entry.school && !entry.degree || /^(higher secondary school|secondary school|school)$/i.test(entry.school);
    if (!genericSchool) return true;
    const key = (entry.degree.match(SCHOOL_LEVEL_LABEL)?.[0] || '').toLowerCase();
    return !normalized.some((other, otherIndex) => otherIndex !== index && other.school &&
      key && (other.degree + ' ' + other.school).toLowerCase().includes(key));
  });
}

// ─── Section heading detector ─────────────────────────────────────────────────
const HEADING_PATTERN = /^(work\s+experience|professional\s+experience|experience|employment|work\s+history|education|academic|qualification|skills|strengths|technical\s+skills|key\s+skills|core\s+skills|projects?|personal\s+projects?|academic\s+projects?|certifications?|certificates?|awards?|achievements?|languages?|interests?|hobbies|references?|contact|internship|training|professional\s+summary|profile\s+summary|summary|objective|profile|about(\s+me)?|extra.?curricular|extracurricular|hackathons?|short\s+courses?|competitions?|workshops?|volunteer|publications?|research|tools?|soft\s+skills?)s?$/i;

const SECTION_HEADINGS = new Set([
  'about me','about','summary','professional summary','profile summary','objective','profile','overview',
  'experience','work experience','employment','work history','professional experience',
  'education','academic background','qualifications',
  'skills','strengths','technical skills','key skills','core competencies','competencies',
  'projects','personal projects','academic projects',
  'certifications','certificates','awards','achievements','accomplishments',
  'languages','interests','hobbies','references','contact','contact information',
  'internships','training','volunteer','publications','research','tools','soft skills',
]);

function isLikelyName(line: string): boolean {
  const l = line.trim();
  if (!l || l.length < 2 || l.length > 60) return false;
  if (SECTION_HEADINGS.has(l.toLowerCase())) return false;
  if (/[@|•\-_=*#/\\&]/.test(l)) return false;
  if (/\d{4}/.test(l)) return false;
  if (/^(http|www)/i.test(l)) return false;
  if (!/[a-zA-Z]/.test(l)) return false;
  const words = l.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  const allCapOrTitle = words.every(w => /^[A-Z][a-zA-Z'.-]*$/.test(w) || /^[A-Z]+$/.test(w));
  if (!allCapOrTitle) return false;
  if (DEGREE_KEYWORDS.test(l) || INSTITUTION_KEYWORDS.test(l)) return false;
  return true;
}

const MIXED_ACCOMPLISHMENT_HEADING = /^(?:competitions?|hackathons?|workshops?|certifications?|awards?|publications?|conferences?)(?:\s*(?:,|\/|&|and)\s*(?:competitions?|hackathons?|workshops?|certifications?|awards?|publications?|conferences?))+$/i;
const PROJECT_HEADING = /^(?:(?:key|selected|personal|academic|technical|professional|major)\s+)?projects?$/i;
const INTERNSHIP_HEADING = /^internships?(?:\s+(?:experience|training|history))?$/i;

function extractSection(lines: string[], headingPattern: RegExp): string[] {
  const startIdx = lines.findIndex(l => headingPattern.test(l.trim()));
  if (startIdx < 0) return [];
  const result: string[] = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const heading = trimmed.replace(/:$/, '');
    if (heading && (HEADING_PATTERN.test(heading) || PROJECT_HEADING.test(heading) || INTERNSHIP_HEADING.test(heading) || MIXED_ACCOMPLISHMENT_HEADING.test(heading))) break;
    if (trimmed) result.push(trimmed);
  }
  return result;
}

// ─── TECH SKILLS keyword list ─────────────────────────────────────────────────
const TECH_SKILLS = [
  'JavaScript','TypeScript','Python','Java','C','C++','C#','PHP','Ruby','Go','Rust','Kotlin','Swift',
  'React','Angular','Vue','Next.js','Node.js','Express','Django','Flask','Spring','Laravel','FastAPI',
  'HTML','CSS','Tailwind','Bootstrap','SASS','jQuery',
  'SQL','MySQL','PostgreSQL','MongoDB','Redis','SQLite','Oracle','Firebase',
  'AWS','Azure','GCP','Docker','Kubernetes','Git','Linux','Terraform','Jenkins','CI/CD',
  'Machine Learning','Deep Learning','TensorFlow','PyTorch','Scikit-learn','Pandas','NumPy','OpenCV',
  'Power BI','PowerBI','Tableau','Excel','MATLAB','R','Hadoop','Spark','Kafka',
  'REST','GraphQL','Microservices','Agile','Scrum','Figma','Jira','Postman', 'Manual Testing', 'Functional Testing', 'Regression Testing', 'API Testing', 'Playwright', 'Selenium', 'Cypress', 'Jira', 'Bugzilla', 'TestNG', 'JUnit', 'Pytest', 'Postman', 'SDLC', 'STLC', 'Defect Tracking', 'Test Cases', 'Smoke Testing', 'Sanity Testing', 'UAT',
  'MERN Stack','MEAN Stack','Full Stack','Data Analysis','Data Science','NLP','IoT',
  'React.js','Angular.js','Node.js','Vue.js','Next.js','Nest.js',
];

// ─── Pure skill/tech-only lines — never treat as company or job title ────────
const SKILL_ONLY_PATTERN = /^(programming\s+languages?|web\s+development|data\s+base|database|tools?|frameworks?|java|python|html|css|javascript|typescript|mysql|mongodb|sql|php|ruby|swift|kotlin|c\+\+|c#|react|angular|vue|node\.?js|express|django|flask|spring|bootstrap|tailwind|sass|jquery|aws|azure|gcp|docker|kubernetes|git|linux|terraform|jenkins|figma|canva|excel|matlab|power\s*bi|tableau|hadoop|spark|kafka|rest|graphql|microservices|agile|scrum|jira|postman)$/i;

// ─── Resume content validator ────────────────────────────────────────────────
function isResumeContent(text: string): boolean {
  const t = text.toLowerCase();
  const hasContact = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text) || /(?:\+?\d[\d\s\-().]{7,}\d)/.test(text);
  const sectionKeywords = ['experience','education','skill','summary','objective','profile',
    'certification','project','internship','employment','qualification','achievement'];
  const sectionHits = sectionKeywords.filter(k => t.includes(k)).length;
  
  // Additional checks for resume-specific content
  const hasNamePattern = /\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/.test(text); // Name-like pattern
  const hasDatePattern = /\b(19|20)\d{2}\b/.test(text); // Years (education/experience dates)
  const hasDegreePattern = /\b(b\.?tech|b\.?e|b\.?sc|m\.?tech|mba|ph\.?d|bachelor|master|diploma|b\.?sc|b\.?a|m\.?a|sslc|hsc)\b/i.test(text);
  const hasCompanyPattern = /\b(company|inc|ltd|pvt|llc|corp|technologies|solutions|services)\b/i.test(text);
  
  // A resume-builder export can be structurally valid even if its contact line
  // is missing or PDF text extraction loses it. Keep the strict contact check
  // for ordinary documents, but allow content-rich resumes with several sections.
  const hasResumeIndicator = hasNamePattern || hasDatePattern || hasDegreePattern || hasCompanyPattern;
  const hasBulletContent = (text.match(/(?:^|\n)\s*[•*-]\s+\S/g) || []).length >= 2;
  const structuredResume = sectionHits >= 4 && text.split(/\s+/).filter(Boolean).length >= 30 &&
    (hasDatePattern || hasDegreePattern || hasCompanyPattern || hasBulletContent);

  return (hasContact && sectionHits >= 2 && hasResumeIndicator) || structuredResume;
}

// ─── LOCAL PARSER ─────────────────────────────────────────────────────────────
function parseResumeLocally(text: string): ParsedResume {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

  // Profile
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  // Phone: must NOT look like a date range (e.g., "2021 - 2025")
  const phoneCandidates = text.match(/(?:\+91[\s-]?)?[6-9]\d{9}|\+?[\d][\d\s\-(). ]{7,}\d/g);
  let phoneMatch = null;
  if (phoneCandidates) {
    for (const pc of phoneCandidates) {
      // Skip if it's clearly a date range (contains 4-digit year + dash + 4-digit year)
      if (/\b(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}\b/.test(pc)) continue;
      // Skip if it's just a year range like "2021 - 2025"
      if (/^\d{4}\s*[-–]\s*\d{4}$/.test(pc.trim())) continue;
      phoneMatch = pc.trim(); break;
    }
  }
  const urlMatch = text.match(/https?:\/\/[^\s]+|(?:linkedin|github)\.com\/[^\s]+/i);
  const cities = ['Chennai','Bangalore','Bengaluru','Mumbai','Hyderabad','Pune','Delhi','Noida','Gurgaon','Kolkata','Ahmedabad','Coimbatore','Kochi','Jaipur','Indore','Bhopal','Nagpur','Surat','Lucknow','Visakhapatnam','Mysore','Madurai','Trichy','Vellore','Pondicherry','Tirupur','Tiruppur'];
  let location = '';
  for (const city of cities) {
    if (new RegExp(`\\b${city}\\b`, 'i').test(text)) { location = city; break; }
  }

  // Name: first 8 lines, must look like a real name (allowing lowercase names too)
  const toTitleCase = (s: string) => s.replace(/\b\w+/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  let name = '';
  for (const line of lines.slice(0, 8)) {
    const normalized = line === line.toUpperCase() && line.length > 1 ? toTitleCase(line) : line;
    // Also accept lowercase names that look like real names (e.g., "subbashinna")
    const looksLikeName = isLikelyName(normalized) || (
      normalized.length >= 3 && normalized.length <= 60 &&
      !SECTION_HEADINGS.has(normalized.toLowerCase()) &&
      !/[@•\-_=#*\/\\&\d]/.test(normalized) &&
      /^[a-zA-Z]/.test(normalized) &&
      normalized.split(/\s+/).length >= 2 &&
      !DEGREE_KEYWORDS.test(normalized) &&
      !INSTITUTION_KEYWORDS.test(normalized)
    );
    if (looksLikeName) { name = normalized; break; }
  }

  // Skills — scan full text for known tech keywords
  const skillsFromText = TECH_SKILLS.filter(k => {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
  });
  // Also extract from skills section — split by colons, commas, pipes, bullets, newlines
  const skillsSection = extractSection(lines, /^(key\s+|technical\s+|core\s+|hard\s+|soft\s+|professional\s+)?(skills?|strengths)(\s+&\s+\w+)?$/i);
  const skillsFromSection = skillsSection
    .join('\n')
    .split(/[,|•\n\/:\t]|\s{2,}/)
    .map(s => s.replace(/^\s*[-–]\s*/, '').trim())
    .filter(s => s.length > 1 && s.length < 50 && /[a-zA-Z]/.test(s) && !SECTION_HEADINGS.has(s.toLowerCase()))
    .filter(s => !/^(database|tools?|frameworks?|technology|web|frontend|backend|languages?|platforms?|concepts?|methodologies?)$/i.test(s));
  // Merge, deduplicate
  const allSkills = [...new Set([...skillsFromText, ...skillsFromSection])];

  // Work Experience — also handles "internship experience" as a section heading
  const expSection = extractSection(lines, /^(work\s+|professional\s+|internship\s+)?(experience|employment|history)$/i);
  const workExperiences: ParsedResume['workExperiences'] = [];
  if (expSection.length > 0) {
    const dateRangePattern = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{2,4})\b.*\b(\d{4}|present|current)\b/i;
    // Strip pipe-separated suffixes: "Dvara KGFS | Chennai" → "Dvara KGFS"
    const stripPipe = (s: string) => s.split(/\s*[|]\s*/)[0].trim();
    const isHeader = (l: string) =>
      !(/^[•\-–*]/.test(l)) &&
      !(/^https?:\/\/|^www\./i.test(l)) &&
      !(/^[\d]/.test(l)) &&
      !SKILL_ONLY_PATTERN.test(l) &&
      l.length > 2 && l.length < 100 &&
      /^[A-Z]/.test(l) &&
      !/^(software|developer|engineer|analyst|manager|designer|intern|student|professional|experienced|skilled|passionate|motivated|dedicated|strong|excellent|proven|responsible|i\s)/i.test(l) &&
      !/^(developed|built|created|analyzed|implemented|designed|completed|worked|gained|responsible|managed|led|handled|assisted|wrote|identified|collaborated|studied|conducted|coordinated|facilitated|participated|performed|optimized|proposed|monitored|ensured|presented|organized|maintained|trained|mentored|coached|launched|delivered|established|improved|increased|reduced|streamlined|strengthened|transformed|generated|prepared|produced|provided|researched|resolved|reviewed|supported|tested|validated|automated|configured|deployed|documented|integrated|migrated|upgraded|architected|authored|championed|spearheaded|pioneered|acted|contributed|learned)/i.test(l);

    let cur: { jobTitle: string; company: string; location?: string; date: string; descriptions: string[] } | null = null;
    for (const line of expSection) {
      const isBullet = /^[•\-–*]/.test(line);
      const isDateLine = dateRangePattern.test(line) && line.length < 80;
      const isBulletDesc = /^(developed|built|created|analyzed|implemented|designed|completed|worked|gained|responsible|managed|led|handled|assisted|wrote|identified|collaborated|studied|conducted|coordinated|facilitated|participated|performed|optimized|proposed|monitored|ensured|presented|organized|maintained|trained|mentored|coached|launched|delivered|established|improved|increased|reduced|streamlined|strengthened|transformed|generated|prepared|produced|provided|researched|resolved|reviewed|supported|tested|validated|automated|configured|deployed|documented|integrated|migrated|upgraded|architected|authored|championed|spearheaded|pioneered)/i.test(line);

      if (isBullet || isBulletDesc) {
        if (cur) { const cleaned = line.replace(/^[•\-–*\d.]+[\s)]*/, '').trim(); if (cleaned) cur.descriptions.push(cleaned); }
        continue;
      }
      if (SKILL_ONLY_PATTERN.test(line)) continue;

      // Fully pipe-separated experience line: "Job Title | Company | Location | Date"
      // e.g. "QA Engineer | QualityWorks Pvt Ltd | Bengaluru | Aug 2024 - Present"
      const pipeSegs = line.split(/\s*\|\s*/).map((s: string) => s.trim()).filter(Boolean);
      const isFullPipeExpLine =
        pipeSegs.length >= 2 &&
        /^[A-Z]/.test(pipeSegs[0]) &&
        !DEGREE_KEYWORDS.test(pipeSegs[0]) &&
        !INSTITUTION_KEYWORDS.test(line) &&
        (dateRangePattern.test(line) || pipeSegs.length >= 3);
      if (isFullPipeExpLine) {
        const dateSegIdx = pipeSegs.findIndex((s: string) => dateRangePattern.test(s));
        const expDate = dateSegIdx >= 0 ? pipeSegs[dateSegIdx] : '';
        const expLocation = dateSegIdx > 2 ? pipeSegs.slice(2, dateSegIdx).join(', ') : '';
        if (cur && (cur.jobTitle || cur.company)) workExperiences.push(cur);
        cur = { jobTitle: pipeSegs[0], company: pipeSegs[1] || '', location: expLocation, date: expDate, descriptions: [] };
        continue;
      }

      // Line like "Dvara KGFS | Chennai" or "8Queens | Chennai" — company with location
      const isPipeCompanyLine = /^[A-Z][\w\s.&'-]+\s*\|\s*[A-Z][a-z]/.test(line) && !dateRangePattern.test(line);
      if (isPipeCompanyLine) {
        if (cur && !cur.company) { cur.company = stripPipe(line); continue; }
        if (cur && (cur.jobTitle || cur.company)) workExperiences.push(cur);
        cur = { jobTitle: '', company: stripPipe(line), date: '', descriptions: [] };
        continue;
      }

      if (isDateLine) {
        const dateOnly = line.match(dateRangePattern)?.[0] || line;
        if (cur && !cur.date) { cur.date = dateOnly; continue; }
        if (cur && (cur.jobTitle || cur.company)) workExperiences.push(cur);
        cur = { jobTitle: '', company: '', date: dateOnly, descriptions: [] };
        continue;
      }
      if (isHeader(line)) {
        // Extract company from "Job Title at Company" or "Job Title - Company" patterns
        const companySplit = line.match(/^(.*?)\s+at\s+(.+)$/i) || line.match(/^(.*?)\s+[-–]\s+(.+)$/);
        const titleOnly = companySplit ? companySplit[1].trim() : line;
        const companyFromTitle = companySplit ? companySplit[2].trim() : '';

        if (cur && !cur.date && !cur.jobTitle) { cur.jobTitle = titleOnly; if (companyFromTitle && !cur.company) cur.company = companyFromTitle; continue; }
        if (cur && cur.date && !cur.jobTitle) { cur.jobTitle = titleOnly; if (companyFromTitle && !cur.company) cur.company = companyFromTitle; continue; }
        if (cur && cur.jobTitle && !cur.company) { cur.company = companyFromTitle || line; continue; }
        if (cur && (cur.jobTitle || cur.company)) workExperiences.push(cur);
        cur = { jobTitle: titleOnly, company: companyFromTitle, date: '', descriptions: [] };
      } else if (cur) {
        const trimmed = line.trim();
        if (trimmed) cur.descriptions.push(trimmed);
      }
    }
    if (cur && (cur.jobTitle || cur.company)) workExperiences.push(cur);
  }

  // Education — handles: inline "B.Tech in IT LICET - Loyola-ICAM", wrapped "College of\nEngineering", standalone degree/school lines
  const eduSection = extractSection(lines, /^education(al\s+(background|qualification))?s?$/i);
  const educations: ParsedResume['educations'] = [];
  if (eduSection.length > 0) {
    const yearRe = /\b(19|20)\d{2}\b/;
    const gpaRe = /\b(gpa|cgpa)[:\s]*([\d.]+)/i;
    const percentRe = /\b(\d{1,3}\.?\d*)\s*%/;
    const yearOfCompletionRe = /year\s+of\s+completion[:\s]*(\d{4})/i;
    const dateRangeRe = /\b(19|20)\d{2}\s*[-–]\s*(?:(19|20)\d{2}|present|current)\b/i;
    const isMetaLine = (l: string) =>
      yearOfCompletionRe.test(l) ||
      (!INSTITUTION_KEYWORDS.test(l) && gpaRe.test(l)) ||
      /^[\d\s\-–\/]+$/.test(l) ||
      (!INSTITUTION_KEYWORDS.test(l) && dateRangeRe.test(l));
    // Degree-only label: short line that IS a degree keyword but NOT an institution name
    const isDegreeOnlyLabel = (l: string) => {
      if (!DEGREE_KEYWORDS.test(l)) return false;
      if (INSTITUTION_KEYWORDS.test(l)) return false;
      if (/\b(loyola|icam|licet|anna|vit|srm|psg|zion|matriculation|higher secondary school|secondary school)\b/i.test(l)) return false;
      if (/\bof\s+\w+\s+and\b/i.test(l) || /\bcollege\s+of\b/i.test(l)) return false;
      return true;
    };
    // Inline line: contains BOTH a degree keyword AND a specific institution word (e.g. "B.Tech in IT LICET - Loyola-ICAM")
    const isInlineDegreeSchool = (l: string) => DEGREE_KEYWORDS.test(l) && /\b(university|college|institute|school|academy|polytechnic|iit|nit|licet|loyola|icam|matriculation)\b/i.test(l);
    // Continuation fragment: short line that is clearly a wrapped part of the previous school name
    const isContinuation = (l: string) =>
      /^(college|university|institute|school|higher secondary school|secondary school|of|and|engineering|technology|science|arts|commerce)\b/i.test(l) &&
      l.split(/\s+/).length <= 5;
    const isInstitutionLine = (l: string) => INSTITUTION_KEYWORDS.test(l) && !isDegreeOnlyLabel(l);

    let cur: ParsedResume['educations'][0] | null = null;
    const pushCur = () => { if (cur && (cur.school || cur.degree)) educations.push(normalizeEducationEntry(cur)); };

    for (const line of eduSection) {
      if (/^[•\-–*]/.test(line)) continue;
      // Fully pipe-separated education line: "Degree | Institution | Year | GPA%"
      // e.g. "B.Sc. Information Technology | Bangalore University | 2024 | 82%"
      const eduPipeSegs = line.split(/\s*\|\s*/).map((s: string) => s.trim()).filter(Boolean);
      if (
        eduPipeSegs.length >= 2 &&
        (DEGREE_KEYWORDS.test(eduPipeSegs[0]) || INSTITUTION_KEYWORDS.test(eduPipeSegs[1] || ''))
      ) {
        pushCur();
        const degSeg  = DEGREE_KEYWORDS.test(eduPipeSegs[0]) ? eduPipeSegs[0] : '';
        const schoolSeg = eduPipeSegs.find((s: string, i: number) =>
          i > 0 && INSTITUTION_KEYWORDS.test(s) && !/^(university|college|school|institute)$/i.test(s)
        ) || eduPipeSegs.find((s: string, i: number) => i > 0 && !DEGREE_KEYWORDS.test(s) && !/^\d/.test(s) && !/^\d{1,3}[.%]/.test(s)) || '';
        const yearSeg = eduPipeSegs.find((s: string) => /^\d{4}$/.test(s.trim())) || '';
        const pctSeg  = eduPipeSegs.find((s: string) => /\d{1,3}\.?\d*\s*%/.test(s)) || '';
        const gpaSeg  = eduPipeSegs.find((s: string) => /\b(gpa|cgpa)[:\s]*[\d.]+/i.test(s)) || '';
        const gpaVal  = gpaSeg
          ? (gpaSeg.match(/[\d.]+/)?.[0] || '')
          : pctSeg
          ? pctSeg.replace('%', '').trim() + '%'
          : '';
        cur = { degree: degSeg, school: schoolSeg, date: yearSeg, gpa: gpaVal || undefined };
        continue;
      }
      const yocMatch = line.match(yearOfCompletionRe);
      const pctMatch = line.match(percentRe);
      const gpaMatch = line.match(gpaRe);
      const hasYear = yearRe.test(line);
      const dateRangeMatch = line.match(dateRangeRe);

      if (yocMatch) { if (cur) cur.date = yocMatch[1]; continue; }
      // Treat HSC/SSLC/class labels as the credential, not as the institution name.
      if (SCHOOL_LEVEL_LABEL.test(line)) {
        pushCur();
        cur = {
          degree: line.replace(yearRe, '').replace(percentRe, '').trim(),
          school: '',
          date: hasYear ? line.match(yearRe)?.[0] || '' : '',
          gpa: pctMatch?.[1] ? `${pctMatch[1]}%` : undefined,
        };
        continue;
      }
      if (!INSTITUTION_KEYWORDS.test(line)) {
        if (gpaMatch) { if (cur) { cur.gpa = gpaMatch[2]; if (hasYear && !cur.date) cur.date = line.match(yearRe)?.[0] || ''; } continue; }
        if (pctMatch && !gpaMatch) { if (cur) { cur.gpa = pctMatch[1]; if (hasYear && !cur.date) cur.date = line.match(yearRe)?.[0] || ''; } continue; }
      }
      if (isMetaLine(line)) { if (cur && !cur.date) cur.date = line.match(yearRe)?.[0] || ''; continue; }

      // Strip pipe-separated metadata: "Loyola-ICAM College of Engineering | CGPA: 8.42" → school + gpa
      const stripEduPipe = (s: string) => s.split(/\s*\|\s*/)[0].trim();
      const extractPipeGpa = (s: string) => {
        const after = s.split(/\s*\|\s*/).slice(1).join(' ');
        const m = after.match(/\b(gpa|cgpa)[:\s]*([\d.]+)/i) || after.match(/([\d.]+)/);
        return m ? (m[2] || m[1]) : null;
      };

      // Continuation fragment of previous school name (e.g. "College of" or "Engineering and Technology")
      if (isContinuation(line) && cur && cur.school && !hasYear) {
        cur.school = (cur.school + ' ' + line).trim();
        continue;
      }

      // Inline: degree + school on same line (e.g. "B.Tech in Information Technology LICET - Loyola-ICAM")
      if (isInlineDegreeSchool(line)) {
        pushCur();
        const instMatch = line.match(/\b(licet|loyola|icam|zion|bethel|matriculation|university|college|institute|school|academy|polytechnic|iit|nit)\b/i);
        if (instMatch && instMatch.index !== undefined) {
          const rawDegree = line.slice(0, instMatch.index).replace(yearRe, '').trim().replace(/[-–,]\s*$/, '').trim();
          const rawSchool = line.slice(instMatch.index);
          const pipeGpa = extractPipeGpa(rawSchool);
          cur = {
            degree: rawDegree,
            school: stripEduPipe(rawSchool).replace(yearRe, '').trim(),
            date: dateRangeMatch ? dateRangeMatch[0] : (hasYear ? line.match(yearRe)?.[0] || '' : ''),
            gpa: pipeGpa || undefined,
          };
        } else {
          cur = { degree: stripEduPipe(line).replace(yearRe, '').trim(), school: '', date: hasYear ? line.match(yearRe)?.[0] || '' : '', gpa: undefined };
        }
        continue;
      }

      if (isDegreeOnlyLabel(line)) {
        if (cur && !cur.degree) {
          cur.degree = line.replace(yearRe, '').replace(gpaRe, '').replace(percentRe, '').trim();
          if (hasYear && !cur.date) cur.date = line.match(yearRe)?.[0] || '';
        } else {
          pushCur();
          cur = { degree: line.replace(yearRe, '').replace(gpaRe, '').replace(percentRe, '').trim(), school: '', date: hasYear ? line.match(yearRe)?.[0] || '' : '', gpa: undefined };
        }
      } else if (isInstitutionLine(line)) {
        // Strip pipe metadata from institution lines too: "Bethel Matriculation Higher Secondary School | 93.64%"
        const pipeGpa = extractPipeGpa(line);
        const cleanSchool = stripEduPipe(line).replace(yearRe, '').replace(gpaRe, '').trim();
        if (cur && !cur.school) {
          cur.school = cleanSchool;
          if (pipeGpa && !cur.gpa) cur.gpa = pipeGpa;
          if (hasYear && !cur.date) cur.date = line.match(yearRe)?.[0] || '';
        } else {
          pushCur();
          cur = { degree: '', school: cleanSchool, date: hasYear ? line.match(yearRe)?.[0] || '' : '', gpa: pipeGpa || undefined };
        }
      }
    }
    pushCur();
  }

  // Projects
  const projSection = extractSection(lines, PROJECT_HEADING);
  const projects: ParsedResume['projects'] = [];
  if (projSection.length > 0) {
    let cur: { name: string; date?: string; descriptions: string[]; description?: string } | null = null;
    for (const line of projSection) {
      const isBullet = /^[•\-–*]/.test(line);
      const hasYear = /\b(19|20)\d{2}\b/.test(line);
      // A project header must: start with capital, be 2+ real words, NOT be a tech-stack/tool-list line,
      // NOT be a sentence fragment (no verb phrases mid-sentence), NOT start with a tech keyword alone
      const wordCount = line.trim().split(/\s+/).length;
      const looksLikeTechList = /^(tech\s+stack|tools?|technologies|stack)[:\s]/i.test(line) ||
        /^[A-Z][a-z]+(?:\s*,\s*[A-Z][a-z]+){2,}/.test(line); // "Ruby on Rails, PostgreSQL, HTML"
      const looksLikeFragment = /,\s*$/.test(line) || // ends with comma
        /^(and|or|with|for|using|via|through|by|of|in|at|to|from|the|a|an)\s/i.test(line) || // starts with conjunction
        /\b(and|for|using|with|via)\s+[a-z]/.test(line.slice(-30)); // ends mid-phrase
      const isProjectHeader = !isBullet && !looksLikeTechList && !looksLikeFragment &&
        wordCount >= 2 && wordCount <= 10 && line.length >= 5 && line.length <= 80 &&
        /^[A-Z]/.test(line) && !SKILL_ONLY_PATTERN.test(line) &&
        // Reject Strengths/soft-skill lines bleeding in
        !/^(strong|excellent|dedicated|proven|highly|passionate|motivated|skilled|experienced|good|great|ability|communication|problem|team|leadership)/i.test(line) &&
        !/^(developed|built|created|analyzed|implemented|designed|completed|worked|gained|innovated|engineered|enabled|ensured|managed|handled|integrated|contributed|learned|performed|deployed)/i.test(line);
      if (!cur && !isBullet && /^(tested|built|developed|created|designed|implemented|deployed)\b/i.test(line)) {
        const match = line.match(/^(?:tested|built|developed|created|designed|implemented|deployed)\s+(?:a|an|the)?\s*([^,.]+?)(?:\s+(?:covering|for|using|with|to)\b|[,.;]|$)/i);
        cur = { name: match?.[1]?.trim() || 'Project details', descriptions: [line] };
      } else if (isProjectHeader && (!cur || cur.descriptions!.length > 0 || !cur.name)) {
        if (cur) projects.push(cur);
        cur = { name: line.replace(/\b(19|20)\d{2}\b/, '').replace(/[-–]\s*$/, '').trim(), date: hasYear ? line.match(/\b(19|20)\d{2}\b/)?.[0] : undefined, descriptions: [] };
      } else if (cur) {
        cur.descriptions!.push(line.replace(/^[•\-–*]\s*/, ''));
      }
    }
    if (cur) projects.push(cur);
  }

  // Summary
  const summarySection = extractSection(lines, /^(summary|professional\s+summary|profile\s+summary|career\s+summary|objective|career\s+objective|profile|about(\s+me)?)$/i);
  const summary = summarySection.join(' ').trim();

  // Certifications — each entry must look like a real cert name (not a sentence fragment)
  const certSection = extractSection(lines, /^certifications?$/i);
  const certifications = certSection
    .filter(l => {
      if (l.length < 4) return false;
      // Skip lines that are clearly sentence continuations or tech-stack lists
      if (/^(and|or|with|for|using|via|through|by|of|in|at|to|from|a|an|the)\s/i.test(l)) return false;
      if (/,\s*$/.test(l)) return false; // ends with comma = fragment
      if (/^(month|week|day|year|intensive|program|covering|completed|course|bootcamp)/i.test(l)) return false;
      // Must start with capital and have at least 2 words OR be a known cert pattern
      const words = l.trim().split(/\s+/);
      return /^[A-Z]/.test(l) && words.length >= 2;
    })
    .map(l => ({ name: l.replace(/^[•\-–*]\s*/, ''), provider: '', date: '' }));

  // Soft skills
  const softSection = extractSection(lines, /^soft\s+skills?$/i);
  const softSkills = softSection
    .join(' ')
    .split(/[,|•\n\/]/)
    .map(s => s.replace(/^\s*[-–]\s*/, '').trim())
    .filter(s => s.length > 1 && s.length < 50);

  return {
    profile: {
      name,
      email: emailMatch?.[0] || '',
      phone: phoneMatch?.[0]?.trim() || '',
      location,
      url: urlMatch?.[0] || '',
    },
    skills: { featuredSkills: allSkills.map(s => ({ skill: s })) },
    workExperiences,
    educations,
    projects,
    summary,
    competitions: [],
    certifications,
    softSkills,
    tools: [],
  };
}

// ─── MERGE: local always wins for education, AI fills gaps elsewhere ──────────
function mergeResults(ai: ParsedResume, local: ParsedResume): ParsedResume {
  const toTitleCase = (s: string) => s.replace(/\b\w+/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

  // Name: prefer AI if valid and not spaced-out (e.g. "A J A Y" is garbage)
  const aiName = ai.profile.name || '';
  const normalizedAiName = aiName === aiName.toUpperCase() && aiName.length > 1 ? toTitleCase(aiName) : aiName;
  const isSpacedOut = /^([A-Z]\s){2,}[A-Z]$/.test(aiName.trim()); // "A J A Y R O S H A N"
  const name = (!isSpacedOut && isLikelyName(normalizedAiName)) ? normalizedAiName : (local.profile.name || '');

  // Phone: prefer local if AI returned garbage (too short, just '+', etc.)
  const aiPhone = (ai.profile.phone || '').replace(/\s/g, '');
  const phone = aiPhone.length >= 7 ? ai.profile.phone : local.profile.phone;

  // Education: prefer local, keep any entry with a real school name or degree label
  const cleanLocalEdu = normalizeEducationList(local.educations);
  const educations = cleanLocalEdu.length > 0 ? cleanLocalEdu : (ai.educations || []);

  // Work experience: prefer AI only if company AND jobTitle are both clean real values
  const isGarbage = (s: string) => !s || /^https?:\/\/|^www\./i.test(s) || /^[\d]{5,}/.test(s) || SKILL_ONLY_PATTERN.test(s);
  const aiValidWork = (ai.workExperiences || []).filter(e =>
    (e.company || e.jobTitle) && !isGarbage(e.company) && !isGarbage(e.jobTitle)
  );
  // Also validate: jobTitle should not look like a company name and vice versa
  // If AI has valid work but company/jobTitle are swapped, fix them
  const fixedAiWork = aiValidWork.map(e => {
    // If jobTitle looks like a company (all caps short word) and company looks like a role, swap
    const titleIsAllCaps = e.jobTitle === e.jobTitle.toUpperCase() && e.jobTitle.length < 20 && !/\s{2,}/.test(e.jobTitle);
    const companyIsRole = /intern|developer|engineer|analyst|manager|designer|program/i.test(e.company);
    if (titleIsAllCaps && companyIsRole) {
      return { ...e, company: e.jobTitle, jobTitle: e.company };
    }
    return e;
  });
  const workExperiences = fixedAiWork.length > 0 ? fixedAiWork : local.workExperiences;

  // Projects: validate AI projects — reject if they look like word-fragments (name < 3 chars or single word < 4 chars)
  const aiValidProjects = (ai.projects || []).filter(p =>
    p.name && p.name.trim().length >= 4 && p.name.trim().split(/\s+/).length >= 1 &&
    !/^(a|an|the|and|or|of|in|at|to|for|is|are|was|were|be|been|being|have|has|had|do|does|did|will|would|could|should|may|might|shall|can|need|dare|ought|used)$/i.test(p.name.trim())
  );
  const projects = aiValidProjects.length > 0 ? aiValidProjects : (local.projects || []);

  // Skills: merge AI + local, deduplicate
  const aiSkills = (ai.skills?.featuredSkills || []).map(s => s.skill).filter(Boolean);
  const localSkills = (local.skills?.featuredSkills || []).map(s => s.skill).filter(Boolean);
  const mergedSkills = [...new Set([...aiSkills, ...localSkills])];

  return {
    profile: {
      name,
      email: ai.profile.email || local.profile.email,
      phone,
      location: ai.profile.location || local.profile.location,
      url: local.profile.url || '',
    },
    skills: { featuredSkills: mergedSkills.map(s => ({ skill: s })) },
    workExperiences,
    educations,
    projects,
    summary: ai.summary?.trim() || local.summary || '',
    competitions: ai.competitions?.length ? ai.competitions : (local.competitions || []),
    certifications: ai.certifications?.length ? ai.certifications : (local.certifications || []),
    softSkills: ai.softSkills?.length ? ai.softSkills : (local.softSkills || []),
    tools: ai.tools?.length ? ai.tools : (local.tools || []),
  };
}

export type AIParseStatus = 'ai' | 'local' | 'ai_empty' | 'ai_error';

export async function parseResumeFromText(
  text: string,
  onStatus?: (status: AIParseStatus, detail?: string) => void
): Promise<ParsedResume> {
  if (!isResumeContent(text))
    throw new Error('The uploaded file does not appear to be a resume. Please upload a valid resume.');

  // LOCAL PARSER IS PRIMARY — always run first, result is the baseline
  const localResult = parseResumeLocally(text);

  try {
    const textHash = await hashText(text);
    const cKey = cacheKey('resume-parse-v21', textHash);
    const cached = getCached<ParsedResume>(cKey);
    if (cached) { onStatus?.('ai'); return cached; }


    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 110000);
    let res: Response;
    try {
    res = await apiFetch(`${API_BASE_URL}/resume/parse-profile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        resumeText: text,
        instructions: 'Extract resume data as strict JSON. Keys: name (full name, no letter-spacing), email, phone (full digits), location, summary, skills[], workExperiences[{jobTitle,company,date,descriptions[]}], educations[{degree,school,date,gpa}], projects[{name,descriptions[]}]. IMPORTANT: Each description must be a complete bullet-point sentence. NEVER split sentences across array entries. NEVER put single words or fragments as separate descriptions. Combine multi-line bullet points into one string. Copy the actual project name, including valid single-word names. Preserve internship and certification details.',
      }),
      signal: controller.signal,
    });
    } finally { clearTimeout(timeout); }

    if (!res.ok) {
      const failure = await res.json().catch(() => ({}));
      onStatus?.('ai_error', `POST /resume/parse-profile returned HTTP ${res.status}. ${failure.error || 'AI service could not complete parsing.'}`);
      return localResult;
    }

    const json = await res.json();
    const raw = json.profileData || json.data?.profileData || json.data || json;

    const p = raw.personal_info
      ? {
          name: raw.personal_info.name || '',
          email: raw.personal_info.email || '',
          phone: raw.personal_info.phone || '',
          location: raw.personal_info.location || '',
          summary: raw.summary || '',
          skills: [...(raw.skills?.technical || []), ...(raw.skills?.frameworks || [])],
          softSkills: raw.skills?.soft || [],
          tools: raw.skills?.tools || [],
          workExperiences: (raw.experience || raw.workExperiences || []).map((e: any) => ({
            jobTitle: e.title || e.jobTitle || '',
            company: e.company || e.companyName || '',
            location: e.location || e.city || '',
            date: e.start_date ? `${e.start_date} - ${e.end_date || 'Present'}` : (e.date || ''),
            descriptions: Array.isArray(e.descriptions) ? e.descriptions : (e.description ? [e.description] : []),
          })),
          educations: (raw.education || raw.educations || []).map((e: any) => normalizeEducationEntry({
            degree: e.degree || e.field_of_study || '',
            school: [e.college, e.university, e.institution, e.school].find((value: any) => value && !/^(university|college|school|institution)$/i.test(String(value).trim())) || '',
            date: e.end_date || e.year || e.date || '',
            gpa: e.gpa || e.cgpa || e.percentage || '',
          })),
          projects: raw.projects || [],
          certifications: (raw.certifications || []).map((c: any) => ({ name: c.name || '', provider: c.issuer || c.provider || '', date: String(c.year || c.date || '') })),
          competitions: raw.competitions || [],
          awards: raw.awards || [],
          workshops: raw.workshops || [],
          publications: raw.publications || [],
          academicAchievements: raw.academicAchievements || [],
        }
      : {
          ...raw,
          educations: (raw.educations || raw.education || []).map((e: any) => normalizeEducationEntry({
            degree: e.degree || e.class || '',
            school: [e.college, e.university, e.institution, e.school].find((value: any) => value && !/^(university|college|school|institution)$/i.test(String(value).trim())) || '',
            date: e.date || e.year || e.end_date || '',
            gpa: e.gpa || e.cgpa || e.percentage || '',
          })),
        };

    if (!p || typeof p !== 'object') { onStatus?.('ai_empty', 'Bad AI response'); return localResult; }

    // Validate AI name — reject spaced-out ("A J A Y") or too short
    const aiNameClean = (p.name || '').trim();
    const aiNameValid = aiNameClean.length >= 4 && !/^([A-Za-z]\s){3,}/.test(aiNameClean);

    // Validate AI phone — must have 7+ digits
    const aiPhoneDigits = (p.phone || '').replace(/\D/g, '');
    const aiPhoneValid = aiPhoneDigits.length >= 7;

    // Validate AI work — filter garbage company/jobTitle
    const isGarbage = (s: string) => !s || /^https?:\/\/|^www\./i.test(s) || /^\d{5,}/.test(s) || SKILL_ONLY_PATTERN.test(s);

    // Merge fragmented AI descriptions (e.g. "startup" + "Trinity Tech Solution" → single entry)
    const mergeFrags = (arr: string[]): string[] => {
      const merged: string[] = [];
      for (const item of arr) {
        const trimmed = item.trim();
        if (!trimmed) continue;
        const wordCount = trimmed.split(/\s+/).length;
        const lastIdx = merged.length - 1;
        // If current fragment is short (≤3 words) and previous entry exists, append to previous
        if (wordCount <= 3 && lastIdx >= 0 && !/^[A-Z][a-z]+/.test(trimmed)) {
          merged[lastIdx] = merged[lastIdx] + ' ' + trimmed;
        } else {
          merged.push(trimmed);
        }
      }
      // Final pass: merge entries ending with punctuation or short entries
      const final: string[] = [];
      for (const item of merged) {
        const endsWithSep = /[,;:]\s*$/.test(item) || item.split(/\s+/).length <= 4;
        if (endsWithSep && final.length > 0) {
          final[final.length - 1] = final[final.length - 1] + ' ' + item;
        } else {
          final.push(item);
        }
      }
      return final;
    };

    const aiWork = (p.workExperiences || p.experience || []).map((e: any) => ({
      jobTitle: e.jobTitle || e.title || '',
      company: e.company || e.companyName || '',
      location: e.location || e.city || '',
      date: e.date || '',
      descriptions: mergeFrags(Array.isArray(e.descriptions) ? e.descriptions : (e.description ? [e.description] : [])),
    })).filter((e: any) => !isGarbage(e.company) && !isGarbage(e.jobTitle));

    // Fix swapped company/jobTitle
    const fixedAiWork = aiWork.map((e: any) => {
      const titleAllCaps = e.jobTitle === e.jobTitle.toUpperCase() && e.jobTitle.length < 20;
      const companyIsRole = /intern|developer|engineer|analyst|manager|designer|program/i.test(e.company);
      return (titleAllCaps && companyIsRole) ? { ...e, company: e.jobTitle, jobTitle: e.company } : e;
    });

    // Validate AI projects — reject word-fragments
    const aiProjects = (p.projects || []).map((pr: any) => ({
      name: pr.name || pr.projectName || '',
      description: pr.description || '',
      descriptions: pr.descriptions || [],
    })).filter((pr: any) => typeof pr.name === 'string' && pr.name.trim().length >= 2 && !SECTION_HEADINGS.has(pr.name.trim().toLowerCase()) && text.toLowerCase().includes(pr.name.trim().toLowerCase()));

    // Validate AI education — must have school or degree with real keywords
    const aiEdu = (p.educations || []).map((e: any) => normalizeEducationEntry({
      degree: e.degree || e.class || '',
      school: [e.college, e.university, e.institution, e.school].find((value: any) => value && !/^(university|college|school|institution)$/i.test(String(value).trim())) || '',
      date: e.date || e.year || '',
      gpa: e.gpa || e.cgpa || e.percentage || '',
      descriptions: e.descriptions || [],
    })).filter((e: any) =>
      e.school.length > 3 || e.degree.length > 1
    );

    // BUILD FINAL RESULT: local is primary, AI fills gaps only
    const cleanLocalEdu = normalizeEducationList(localResult.educations);
    const cleanAiEdu = normalizeEducationList(aiEdu);

    const merged: ParsedResume = {
      profile: {
        name: aiNameValid ? aiNameClean : localResult.profile.name,
        email: p.email || localResult.profile.email,
        phone: aiPhoneValid ? p.phone : localResult.profile.phone,
        location: p.location || localResult.profile.location,
        url: localResult.profile.url || '',
      },
      skills: {
        featuredSkills: [...new Set([
          ...(p.skills || []).map((s: any) => typeof s === 'string' ? s : s?.skill || '').filter(Boolean),
          ...localResult.skills.featuredSkills.map(s => s.skill),
        ])].map(s => ({ skill: s })),
      },
      // Work: local preferred (structured), AI fills gaps only
      workExperiences: localResult.workExperiences.length
        ? localResult.workExperiences
        : fixedAiWork,
      // Education: local first, AI fallback
      educations: cleanLocalEdu.length > 0 ? cleanLocalEdu : cleanAiEdu,
      projects: Array.isArray(p.projects) ? aiProjects : localResult.projects,
      summary: (p.summary || '').trim() || localResult.summary || '',
      competitions: Array.isArray(p.competitions) ? p.competitions : localResult.competitions,
      awards: Array.isArray(p.awards) ? p.awards : localResult.awards,
      workshops: Array.isArray(p.workshops) ? p.workshops : localResult.workshops,
      publications: Array.isArray(p.publications) ? p.publications : localResult.publications,
      academicAchievements: Array.isArray(p.academicAchievements) ? p.academicAchievements : localResult.academicAchievements,
      certifications: Array.isArray(p.certifications) ? p.certifications : localResult.certifications,
      softSkills: p.softSkills?.length ? p.softSkills : (localResult.softSkills || []),
      tools: p.tools?.length ? p.tools : (localResult.tools || []),
    };

    if (Array.isArray(raw.parserWarnings) && raw.parserWarnings.length) {
      onStatus?.('ai_empty', raw.parserWarnings.join(' '));
    } else {
      setCached(cKey, merged, RESUME_CACHE_TTL);
      onStatus?.('ai');
    }
    return merged;
  } catch (e: any) {
    const isTimeout = e?.name === 'AbortError';
    onStatus?.('ai_error', isTimeout ? 'AI timeout — using local parser' : (e?.message || 'Network error'));
    return localResult;
  }
}
