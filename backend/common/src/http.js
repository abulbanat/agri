const axios = require('axios');

async function forward(method, baseUrl, path, body, headers = {}) {
  const response = await axios({
    method,
    url: `${baseUrl}${path}`,
    data: body,
    headers,
    validateStatus: () => true
  });

  return {
    status: response.status,
    data: response.data
  };
}

module.exports = {
  forward
};
