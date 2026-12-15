// PM2 进程管理配置文件
const path = require('path');

module.exports = {
  apps: [
    {
      name: 'elderly-health-backend',
      script: 'server.js',
      cwd: path.join(__dirname, '../server'),
      env_file: path.join(__dirname, '../server/.env'),
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 5000
      }
    }
  ]
};
