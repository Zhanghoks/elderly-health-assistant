// JWT 配置 - 统一管理密钥，杜绝多处硬编码兜底值
const crypto = require('crypto');

function resolveSecret() {
  const secret = process.env.JWT_SECRET;

  if (secret && secret.length >= 16) {
    return secret;
  }

  // 生产环境必须配置足够强度的密钥，缺失时直接拒绝启动（fail-fast）
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'JWT_SECRET 未配置或长度不足 16 位。生产环境必须在环境变量中配置强随机密钥后再启动。'
    );
  }

  // 开发环境：生成临时随机密钥（重启后旧 Token 全部失效），并明确警告
  console.warn('⚠️  未配置 JWT_SECRET，已生成临时随机密钥（仅限开发环境，服务重启后所有 Token 失效）');
  return crypto.randomBytes(32).toString('hex');
}

module.exports = {
  JWT_SECRET: resolveSecret(),
  JWT_EXPIRE: process.env.JWT_EXPIRE || '7d'
};
