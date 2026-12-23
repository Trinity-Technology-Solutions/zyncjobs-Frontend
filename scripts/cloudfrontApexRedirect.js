// Viewer request function for the apex redirect distribution's default behavior.
function handler(event) {
  var request = event.request;
  var query = request.querystring || {};
  var pairs = [];

  Object.keys(query).forEach(function (name) {
    var entry = query[name];
    (entry.multiValue || [entry]).forEach(function (item) {
      pairs.push(name + '=' + item.value);
    });
  });

  var querySuffix = pairs.length ? '?' + pairs.join('&') : '';
  return {
    statusCode: 301,
    statusDescription: 'Moved Permanently',
    headers: {
      location: { value: 'https://www.zyncjobs.com' + request.uri + querySuffix },
    },
  };
}
