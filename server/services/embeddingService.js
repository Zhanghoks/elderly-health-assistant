// 本地 Python 嵌入服务的轻量客户端；健康咨询正文只发往 127.0.0.1，不经过第三方。
const axios = require('axios');

const SERVICE_URL = process.env.EMBEDDING_SERVICE_URL || 'http://127.0.0.1:8765';

async function embed(texts, { query = false } = {}) {
  const response = await axios.post(`${SERVICE_URL}/embed`, { texts, query }, { timeout: 120000 });
  return response.data.embeddings;
}

async function embedQuery(text) {
  const vectors = await embed([text], { query: true });
  return vectors[0];
}

async function health() {
  const response = await axios.get(`${SERVICE_URL}/health`, { timeout: 5000 });
  return response.data;
}

module.exports = { embed, embedQuery, health, SERVICE_URL };
