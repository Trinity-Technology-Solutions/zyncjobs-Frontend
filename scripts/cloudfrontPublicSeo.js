import cf from 'cloudfront';

function handler(event) {
  var request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return request;

  var publicPages = [
    '/', '/about', '/features', '/why-zyncjobs', '/contact', '/help',
    '/job-listings', '/companies', '/employers', '/interview-tips',
    '/terms', '/privacy', '/accessibility',
  ];
  var path = request.uri.replace(/\/+$/, '') || '/';
  var isPublic = publicPages.indexOf(path) !== -1;
  var isJob = /^\/jobs\/[^/]+$/.test(path);
  var host = request.headers.host && request.headers.host.value;
  var company = path === '/company-details' && (request.querystring || {}).company;
  var companyName = '';
  if (company && !company.multiValue) {
    try {
      companyName = decodeURIComponent(company.value.replace(/\+/g, ' ')).trim();
    } catch (_) {
      return { statusCode: 400, statusDescription: 'Bad Request' };
    }
    if (companyName.length > 255) return { statusCode: 400, statusDescription: 'Bad Request' };
  }

  if ((isPublic || isJob || companyName) && (host === 'zyncjobs.com' || request.uri !== path)) {
    var values = [];
    Object.keys(request.querystring || {}).forEach(function (key) {
      var entry = request.querystring[key];
      (entry.multiValue || [entry]).forEach(function (item) {
        values.push(path === '/job-listings' || companyName
          ? key + '=' + item.value
          : encodeURIComponent(key) + '=' + encodeURIComponent(item.value));
      });
    });
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        location: { value: 'https://www.zyncjobs.com' + path + (values.length ? '?' + values.join('&') : '') },
      },
    };
  }

  if (companyName) {
    request.uri = '/seo/company-details/' + Buffer.from(companyName).toString('hex');
    cf.selectRequestOriginById('api.zyncjobs.com');
    return request;
  }

  if (path === '/job-listings') {
    var filters = [];
    var query = request.querystring || {};
    ['q', 'category', 'location'].forEach(function (key) {
      var entry = query[key];
      if (!entry || entry.multiValue) return;
      var value = entry.value.replace(/\+/g, ' ');
      try {
        value = decodeURIComponent(value);
      } catch (_) {
        // Keep the original value if the request contains malformed escapes.
      }
      value = value.trim().slice(0, 120);
      var lastCode = value.charCodeAt(value.length - 1);
      if (lastCode >= 0xD800 && lastCode <= 0xDBFF) value = value.slice(0, -1);
      if (value) filters.push(key + '=' + encodeURIComponent(value));
    });
    if (filters.length) {
      // The default cache policy ignores query strings, so carry filters in the origin path.
      request.uri = '/seo/job-listings/' + Buffer.from(filters.join('&')).toString('hex');
      cf.selectRequestOriginById('api.zyncjobs.com');
      return request;
    }
  }

  var appOnlyPages = [
    '/login', '/employer-login', '/candidate-register', '/employer-register',
    '/role-selection', '/forgot-password', '/verify-email', '/dashboard',
    '/employer-dashboard', '/employer-complete-profile', '/employer-profile',
    '/ats-dashboard', '/settings', '/privacy-settings', '/profile-visibility',
    '/my-jobs', '/my-applications', '/candidate-messages', '/interviews',
    '/alerts', '/job-alert-notifications', '/candidate-profile-view',
    '/resume-vetting', '/candidate-ranking', '/candidate-review', '/job-application',
    '/job-posting', '/job-posting-selection', '/job-parsing', '/job-management',
    '/bulk-job-import', '/analytics', '/application-management',
    '/team/accept', '/interview-invite',
    '/company-profile', '/company-review', '/job-refresh-management',
    '/career-coach', '/career-roadmap', '/ai-recruiter', '/skill-gap-analysis',
    '/skill-assessment', '/resume-builder', '/resume-studio', '/resume-score',
    '/resume-parser', '/resume-upload', '/candidate-search', '/recruiter-actions',
    '/search-appearances', '/meeting-test', '/recommended-jobs', '/job-matches',
  ];
  if (isPublic) {
    request.uri = '/seo-pages/' + (path === '/' ? 'home' : path.slice(1)) + '.html';
  } else if (appOnlyPages.indexOf(path) !== -1 || /^\/(?:admin|reset-password|assessment-review)(?:\/|$)/.test(path)) {
    request.uri = '/seo-pages/app-only.html';
  } else {
    var clientRoutes = [
      '/company-details', '/company-jobs',
      '/company-view', '/employer-plans', '/job-hunting', '/job-role', '/skill-detail',
      '/search', '/resume-help', '/salary-insights',
    ];
    if (clientRoutes.indexOf(path) !== -1) {
      request.uri = '/index.html';
    } else if (!isJob && path !== '/job-detail' && !/\.[^/]+$/.test(path)) {
      return { statusCode: 404, statusDescription: 'Not Found' };
    }
  }
  return request;
}
