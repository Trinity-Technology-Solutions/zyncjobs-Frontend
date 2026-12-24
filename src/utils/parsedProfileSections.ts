// Preserve complete structured resume sections and merge partial parses with existing profile details.
export const mapParsedSections = (p: any, old: any) => {
  const text = (value: any) => typeof value === 'string' ? value.trim() : '';
  const description = (entry: any) => {
    const values = [Array.isArray(entry.descriptions) && entry.descriptions.length ? entry.descriptions : entry.description, entry.details, entry.responsibilities];
    return [...new Set(values.flatMap(value => Array.isArray(value) ? value.map(text) : [text(value)]).filter(Boolean))].join("\n");
  };
  const year = (value: any) => text(value).match(/\d{4}/)?.[0] || '';
  const month = (value: any) => {
    const valueText = text(value);
    const named = valueText.match(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i)?.[0];
    const number = valueText.match(/^\d{4}[-/](\d{2})/)?.[1];
    return named || (number ? ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(number) - 1] || '' : '');
  };
  const merge = (incoming: any[], previous: any, identity: (item: any) => string) => {
    const saved = Array.isArray(previous) ? previous : previous && typeof previous === "object" ? [previous] : [];
    const result = saved.map(item => ({ ...item }));
    for (const item of incoming) {
      const key = identity(item).trim().toLowerCase();
      if (!key) continue;
      const index = result.findIndex(existing => identity(existing).trim().toLowerCase() === key);
      const useful = Object.fromEntries(Object.entries(item).filter(([, value]) => value !== '' && value !== undefined && value !== null && (!Array.isArray(value) || value.length)));
      if (index >= 0) {
        if (p?.parserWarnings?.length && typeof result[index].description === 'string' && typeof useful.description === 'string' && result[index].description.length > useful.description.length) delete useful.description;
        result[index] = { ...result[index], ...useful };
      } else result.push(useful);
    }
    return result;
  };
  const projects = (Array.isArray(p?.projects) ? p.projects : []).map((value: any) => {
    const entry = typeof value === 'string' ? { name: value } : value || {};
    return { projectName: text(entry.name || entry.projectName || entry.title), description: description(entry), projectUrl: text(entry.projectUrl || entry.url || entry.link), technologies: Array.isArray(entry.technologies) ? entry.technologies : [], startYear: year(entry.startDate), endYear: year(entry.endDate) };
  });
  const certifications = (Array.isArray(p?.certifications) ? p.certifications : []).map((value: any) => {
    const entry = typeof value === 'string' ? { name: value } : value || {};
    const issued = entry.issuedDate || entry.issueDate || entry.date || entry.year || entry.startDate || '';
    const expiry = entry.expiryDate || entry.expirationDate || entry.endDate || '';
    return { certificationName: text(entry.name || entry.certificationName || entry.title), provider: text(entry.provider || entry.issuer || entry.organization), description: description(entry), startMonth: month(issued), startYear: year(issued), endMonth: month(expiry), endYear: year(expiry), completionId: text(entry.credentialId || entry.completionId || entry.certificateId), certificationUrl: text(entry.certificationUrl || entry.credentialUrl || entry.url), ...(typeof entry.noExpiry === 'boolean' ? { noExpiry: entry.noExpiry } : {}) };
  });
  const internships = (Array.isArray(p?.internships) ? p.internships : []).map((entry: any) => {
    const range = text(entry.date).match(/^(.*?\d{4})\s*[-\u2013]\s*(.+)$/);
    const start = entry.startDate || entry.start_date || range?.[1] || entry.date || '';
    const end = entry.endDate || entry.end_date || range?.[2] || '';
    return { companyName: text(entry.company || entry.companyName || entry.organization), designation: text(entry.jobTitle || entry.title || entry.designation || entry.role), description: description(entry), startMonth: month(start), startYear: year(start), endMonth: month(end), endYear: year(end), currentlyWorking: /present|current/i.test(text(end)) || entry.current === true };
  }).filter((entry: any) => entry.companyName || entry.designation);
  const entryText = (value: any) => typeof value === 'string' ? value : [value?.name, description(value || {})].filter(Boolean).join(' - ');
  const competitionAward = (value: string) => /\b(?:finalist|runner[- ]up|winner|first place|second place|third place)\b/i.test(value);
  const competitions: string[] = Array.isArray(p?.competitions) ? p.competitions.map(entryText).filter(Boolean) : [];
  const publications: string[] = Array.isArray(p?.publications) ? p.publications.map(entryText).filter(Boolean) : [];
  const cleanAchievements = (value: any) => {
    let inMisclassifiedInternship = false;
    return text(value).split('\n').filter(line => {
      const publication = line.match(/^Publication:\s*(.*)$/i);
      if (!publication) inMisclassifiedInternship = false;
      else if (/^internships?(?:\s+(?:experience|training|history))?\s*:?$/i.test(publication[1])) inMisclassifiedInternship = true;
      if (inMisclassifiedInternship) return !internships.length;
      if (publication && publications.some(entry => entry.replace(/\s+/g, ' ').toLowerCase().includes(publication[1].trim().toLowerCase()))) return false;
      return !competitions.some(entry => competitionAward(entry) && line.trim() === `Competition: ${entry}`);
    }).join('\n');
  };
  const combine = (previous: any, incoming: string[]) => [...new Set(
    [...(Array.isArray(previous) ? previous.map(entryText) : text(previous).split("\n")), ...incoming]
      .map(text).filter(Boolean)
  )].join("\n");
  const accomplishmentTitles = new Set([...certifications.map(item => item.certificationName), ...(['awards', 'competitions', 'workshops', 'publications'] as const).flatMap(key =>
    Array.isArray(p?.[key]) ? p[key].map((entry: any) => text(typeof entry === 'string' ? entry : entry?.name)) : []
  )].map(value => value.toLowerCase()).filter(Boolean));
  const validProject = (item: any) => {
    const name = text(item?.projectName);
    const normalized = name.toLowerCase();
    const profileLabels = [p?.name, p?.title, p?.profile?.name, old?.name, old?.jobTitle].map(value => text(value).toLowerCase());
    return name && !profileLabels.includes(normalized) && !accomplishmentTitles.has(normalized) && !/\|.*\|/.test(name) &&
      !/^(?:publication link\s*:|(?:https?:\/\/)?(?:www\.)?linkedin\.com\/)/i.test(name) &&
      !/^(?:competitions?|workshops?|certifications?|awards?|publications?|conferences?)(?:\s*(?:,|&|and)\s*(?:competitions?|workshops?|certifications?|awards?|publications?|conferences?))*$/i.test(name);
  };
  return {
    projects: merge(projects.filter(validProject), Array.isArray(old?.projects) ? old.projects.filter(validProject) : [], item => item.projectName || ''),
    certifications: merge(certifications, old?.certifications, item => item.certificationName || ''),
    internships: merge(internships, old?.internships, item => `${item.companyName || ''}|${item.designation || ''}`),
    languages: Array.isArray(p?.languages) && p.languages.length ? p.languages : old?.languages || [],
    awards: combine(old?.awards, [...(Array.isArray(p?.awards) ? p.awards.map(entryText) : []), ...competitions.filter(competitionAward)]),
    academicAchievements: combine(typeof old?.academicAchievements === 'string' ? cleanAchievements(old.academicAchievements) : old?.academicAchievements, [
      ...competitions.filter(entry => !competitionAward(entry)).map(entry => `Competition: ${entry}`),
      ...(Array.isArray(p?.workshops) ? p.workshops.map(entryText).filter(Boolean).map((entry: string) => `Workshop: ${entry}`) : []),
      ...publications.map(entry => `Publication: ${entry}`),
      ...(Array.isArray(p?.academicAchievements) ? p.academicAchievements.map(entryText) : []),
    ]),
  };
};

