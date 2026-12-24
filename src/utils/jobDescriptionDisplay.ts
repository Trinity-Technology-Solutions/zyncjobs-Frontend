import { decodeHtmlEntities } from './textUtils';

const sectionHeaders: Record<string, string> = {
  'job summary': 'summary', 'job overview': 'summary', 'overview': 'summary',
  'about the role': 'summary', 'role overview': 'summary',
  'what you will do': 'responsibilities',
  'roles and responsibilities': 'responsibilities', 'roles & responsibilities': 'responsibilities',
  'key responsibilities': 'responsibilities', 'responsibilities': 'responsibilities',
  'role & responsibilities': 'responsibilities', 'role and responsibilities': 'responsibilities',
  'what we are looking for': 'requirements',
  'requirements': 'requirements', 'mandatory skills': 'requirements',
  'required skills': 'requirements', 'required skills & qualifications': 'requirements', 'required skills and qualifications': 'requirements', 'qualifications': 'requirements',
  'technical skills & expertise': 'skills',
  'required technical skills': 'skills', 'technical skills': 'skills',
  'key skill sets': 'skills',
  'what makes you stand out': 'competencies',
  'professional and soft skills': 'competencies', 'soft skills': 'competencies',
  'behavioral competencies': 'competencies',
  'experience & education': 'expEdu',
  'experience': 'expEdu', 'education': 'expEdu', 'employment type': 'expEdu',
  'compensation': 'benefits', 'compensation and benefits': 'benefits', 'compensation & benefits': 'benefits',
  'what we offer': 'benefits', 'benefits': 'benefits',
  'good to have': 'goodtohave', 'nice to have': 'goodtohave', 'preferred skills': 'goodtohave', 'preferred qualifications': 'goodtohave',
  'eligibility criteria': 'eligibility', 'eligibility': 'eligibility',
  'about the company': 'about', 'about us': 'about',
  'how to apply': 'apply', 'application instructions': 'apply',
};

function descriptionLines(value: string): string[] {
  return decodeHtmlEntities(value)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/?(?:ul|ol|p|div|h[1-6]|li)\b[^>]*>|<br\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>/gi, '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

function normalizedWords(value: string): string[] {
  return decodeHtmlEntities(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
}

function isNearDuplicate(left: string, right: string): boolean {
  const normalizedLeft = normalizedWords(left).join(' ');
  const normalizedRight = normalizedWords(right).join(' ');
  if (!normalizedLeft || !normalizedRight) return false;
  if (normalizedLeft === normalizedRight) return true;
  if (
    Math.min(normalizedLeft.length, normalizedRight.length) >= 60 &&
    (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft))
  ) return true;

  const leftWords = new Set(normalizedLeft.split(' '));
  const rightWords = new Set(normalizedRight.split(' '));
  if (Math.min(leftWords.size, rightWords.size) < 5 || Math.abs(leftWords.size - rightWords.size) > 2) return false;
  const sharedWords = [...leftWords].filter(word => rightWords.has(word)).length;
  return sharedWords / Math.max(leftWords.size, rightWords.size) >= 0.85;
}

export function getJobDescriptionSections(description: string, requirements = ''): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current = 'summary';
  for (const raw of descriptionLines(description)) {
    const line = raw.replace(/^#{1,6}\s+/, '').replace(/\*\*([^*]+)\*\*/g, '$1');
    const headingLine = line.replace(/^[-*•–]\s+/, '');
    const colon = headingLine.indexOf(':');
    const heading = (colon < 0 ? headingLine : headingLine.slice(0, colon)).trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(sectionHeaders, heading)) {
      current = sectionHeaders[heading];
      const content = colon < 0 ? '' : headingLine.slice(colon + 1).trim();
      if (content) (sections[current] ??= []).push(content);
      continue;
    }
    (sections[current] ??= []).push(line);
  }

  const structuredRequirements = descriptionLines(requirements)
    .map(line => line.replace(/^[-*•–]\s+/, '').trim())
    .filter(Boolean);
  for (const [index, line] of (sections.requirements ?? []).entries()) {
    const canonicalRequirement = structuredRequirements.find(candidate => isNearDuplicate(line, candidate));
    if (canonicalRequirement) sections.requirements[index] = canonicalRequirement;
  }

  return sections;
}

export function localizeApplyInstructions(line: string): string {
  return line.replace(/\[[^\]]+\]\(https?:\/\/(?:www\.)?zyncjobs\.com\/?\)/gi, 'zyncjobs.com').replace(
    /\bapply\s+(?:through|via|on|at)\s+(?:ZyncJobs\s+(?:at|on)\s+)?(?:https?:\/\/)?(?:www\.)?zyncjobs\.com\/?(?=\s|[.,;!?](?!\w)|$)|\bapply\s+(?:through|via|on)\s+ZyncJobs\b(?!\.[a-z]|\s+(?:at|on)\s+)/gi,
    match => `${match.startsWith('A') ? 'Apply' : 'apply'} directly from this listing`,
  );
}

export function getJobBenefitItems(benefits: unknown): string[] {
  const raw = Array.isArray(benefits)
    ? benefits.filter((item): item is string => typeof item === 'string').join('\n')
    : typeof benefits === 'string' ? benefits : '';
  if (!raw.trim()) return [];
  const sections = getJobDescriptionSections(raw);
  const lines = sections.benefits ?? sections.summary ?? [];
  const items = !Array.isArray(benefits) && !/[<\n]/.test(decodeHtmlEntities(raw)) && lines.length === 1
    ? lines[0].split(',')
    : lines;
  return [...new Set(items.map(item => item.replace(/^[-??*]\s+/, '').trim()).filter(Boolean))];
}
