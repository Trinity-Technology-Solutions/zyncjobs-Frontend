function handler(event) {
  var request = event.request;
  var response = event.response;
  var headers = response.headers;

  if ((request.method !== 'GET' && request.method !== 'HEAD') || response.statusCode !== 200) {
    return response;
  }
  if (headers['cache-control'] || headers['set-cookie'] || Object.keys(response.cookies || {}).length) {
    return response;
  }

  var contentType = headers['content-type'] ? headers['content-type'].value.split(';')[0].trim().toLowerCase() : '';
  var asset = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css)$/.exec(request.uri);
  var isHashedAsset = asset && (asset[1] === 'css'
    ? contentType === 'text/css'
    : contentType === 'application/javascript' || contentType === 'text/javascript');

  if (isHashedAsset) {
    headers['cache-control'] = { value: 'public, max-age=31536000, immutable' };
  } else if (!request.uri.startsWith('/assets/') && contentType === 'text/html') {
    headers['cache-control'] = { value: 'no-cache' };
  }

  return response;
}
