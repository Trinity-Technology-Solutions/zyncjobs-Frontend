export function companyProfilePath(name: string): string {
  return `/company-details?company=${encodeURIComponent(name.trim())}`;
}
