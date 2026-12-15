// 数据库配置

// MongoDB连接配置
const mongoConfig = {
  uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant',
  options: {
    serverSelectionTimeoutMS: 2500
  }
};

module.exports = {
  mongoConfig
};
