import React from 'react';
import { useLocation } from 'react-router-dom';
import { FileText, MessageSquare, Compass, CheckSquare, Instagram, Linkedin, Facebook, Globe } from 'lucide-react';
import { isEmployerPagePath } from '../utils/rolePermissions';

interface FooterProps {
  onNavigate?: (page: string, topic?: string) => void;
  user?: { name: string; type: 'candidate' | 'employer' } | null;
}

const Footer: React.FC<FooterProps> = ({ onNavigate, user }) => {
  const location = useLocation();
  const onEmployerPage = isEmployerPagePath(location.pathname);
  const isCandidate = user?.type === 'candidate' && !onEmployerPage;

  const handleEmployerLink = (page: string) => {
    if (!onNavigate) return;
    // If no user is logged in or user is a candidate, go to the employer page
    if (!user || isCandidate) {
      onNavigate('employers');
    } else {
      onNavigate(page);
    }
  };

  const jobSeekerLinks = [
    { name: "Find Jobs", action: () => onNavigate && onNavigate('job-listings') },
    { name: "Browse Companies", action: () => onNavigate && onNavigate('companies') },

  ];

  const employerLinks = [
    { name: "Post a Job", action: () => handleEmployerLink('job-posting-selection') },
    { name: "Find Candidates", action: () => handleEmployerLink('candidate-search') },
    { name: "Employer Solutions", action: () => handleEmployerLink('employers') },
    { name: "Hiring Dashboard", action: () => handleEmployerLink('dashboard') },
  ];

  const isEmployer = user?.type === 'employer' || onEmployerPage;

  const resourceLinks = [
    { name: "Resume Studio", icon: FileText, action: () => onNavigate && onNavigate('resume-studio'), candidateOnly: true },
    { name: "Interview Preparation", icon: MessageSquare, action: () => onNavigate && onNavigate('interview-tips'), candidateOnly: true },
    { name: "Career Guidance", icon: Compass, action: () => onNavigate && onNavigate('career-coach'), candidateOnly: true },
    { name: "Skill Check", icon: CheckSquare, action: () => onNavigate && onNavigate('skill-assessment'), candidateOnly: true },
  ].filter(link => !isEmployer || !link.candidateOnly);

  const companyLinks = [
    { name: "About ZyncJobs", action: () => onNavigate && onNavigate('about') },
    { name: "Why ZyncJobs?", action: () => onNavigate && onNavigate('why-zyncjobs') },
    { name: "Contact Us", action: () => onNavigate && onNavigate('contact') },
    { name: "Help Center", action: () => onNavigate && onNavigate('help') }
  ];

  const legalLinks = [
    { name: "Terms & Conditions", href: '#', onClick: () => onNavigate && onNavigate('terms') },
    { name: "Privacy Policy", href: '#', onClick: () => onNavigate && onNavigate('privacy') },
    { name: "Accessibility", href: '#', onClick: () => onNavigate && onNavigate('accessibility') }
  ];

  return (
    <footer className={`portal-footer ${isEmployer ? 'portal-footer-employer' : 'portal-footer-candidate'}`} role="contentinfo" aria-label="Site footer">
      <div className="portal-footer-container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="portal-footer-main">
        <div className="portal-footer-brand">
          <img 
            src="/images/zyncjobs-logo.png" 
            alt="ZyncJobs" 
            className="h-9 sm:h-11 w-auto mb-3 sm:mb-4 object-contain"
          />
          <p className="text-gray-600 text-sm sm:text-base mb-4 sm:mb-5 leading-relaxed max-w-2xl">
            The smart platform connecting job seekers and employers across every field and industry. Find jobs, hire talent, and grow your career.
          </p>
          <div className="portal-footer-socials flex items-center gap-4">
            <a href="https://www.zyncjobs.com" target="_blank" rel="noopener noreferrer" className="text-gray-500 hover:text-gray-900 transition-colors" aria-label="Website">
              <Globe className="w-5 h-5" />
            </a>
            <a href="https://www.instagram.com/zyncjobs" target="_blank" rel="noopener noreferrer" className="text-gray-500 hover:text-pink-600 transition-colors" aria-label="Instagram">
              <Instagram className="w-5 h-5" />
            </a>
            <a href="https://www.facebook.com/profile.php?id=61590278558520" target="_blank" rel="noopener noreferrer" className="text-gray-500 hover:text-blue-600 transition-colors" aria-label="Facebook">
              <Facebook className="w-5 h-5" />
            </a>
            <a href="https://www.linkedin.com/company/zyncjobs-com/?viewAsMember=true" target="_blank" rel="noopener noreferrer" className="text-gray-500 hover:text-blue-700 transition-colors" aria-label="LinkedIn">
              <Linkedin className="w-5 h-5" />
            </a>
          </div>
        </div>
        
        <nav className="portal-footer-links" aria-label="Footer navigation">
          {!isEmployer && (
          <div>
            <div className="text-base sm:text-lg font-semibold mb-3 sm:mb-4 text-gray-900" id="footer-jobseekers">For Job Seekers</div>
            <ul className="space-y-2.5 sm:space-y-3" aria-labelledby="footer-jobseekers">
              {jobSeekerLinks.map((link, index) => (
                <li key={index}>
                  <button 
                    onClick={link.action}
                    className="text-gray-600 hover:text-gray-900 transition-colors text-left text-sm sm:text-base cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                  >
                    {link.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          )}
          
          {/* For Employers — hidden on candidate-facing pages */}
          {!isCandidate && (
          <div>
            <div className="text-base sm:text-lg font-semibold mb-3 sm:mb-4 text-gray-900" id="footer-employers">For Employers</div>
            <ul className="space-y-2.5 sm:space-y-3" aria-labelledby="footer-employers">
              {employerLinks.map((link, index) => (
                <li key={index}>
                  <button
                    onClick={link.action}
                    className="text-gray-600 hover:text-gray-900 transition-colors text-left text-sm sm:text-base cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                  >
                    {link.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          )}
          
          {resourceLinks.length > 0 && (
          <div>
            <div className="text-base sm:text-lg font-semibold mb-3 sm:mb-4 text-gray-900" id="footer-resources">Resources</div>
            <ul className="space-y-2.5 sm:space-y-3" aria-labelledby="footer-resources">
              {resourceLinks.map((link, index) => (
                <li key={index}>
                  <button 
                    onClick={link.action}
                    className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors text-left text-sm sm:text-base cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                  >
                    <link.icon className="w-4 h-4 flex-shrink-0" />
                    {link.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          )}
          
          <div>
            <div className="text-base sm:text-lg font-semibold mb-3 sm:mb-4 text-gray-900" id="footer-company">Company</div>
            <ul className="space-y-2.5 sm:space-y-3" aria-labelledby="footer-company">
              {companyLinks.map((link, index) => (
                <li key={index}>
                  <button 
                    onClick={link.action}
                    className="text-gray-600 hover:text-gray-900 transition-colors text-left text-sm sm:text-base cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                  >
                    {link.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </nav>
        </div>
        
        <div className="portal-footer-bottom">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
            <div className="text-gray-500 text-xs sm:text-sm text-center sm:text-left">
              © 2026 ZyncJobs. All rights reserved.
            </div>
            <div className="flex flex-wrap justify-center sm:justify-end gap-4 sm:gap-6 text-xs sm:text-sm">
              {legalLinks.map((link, index) => (
                <button
                  key={index}
                  onClick={link.onClick}
                  className="text-gray-500 hover:text-gray-900 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                >
                  {link.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
