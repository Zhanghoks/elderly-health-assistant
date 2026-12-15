// 离线管理员角色设置；不开放公开注册提权。
// 用法：node scripts/setUserRole.js --username=reviewer1 --role=reviewer
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const User = require('../models/User');

const ROLES = ['user', 'editor', 'reviewer', 'admin'];

(async () => {
  const username = process.argv.find((arg) => arg.startsWith('--username='))?.slice('--username='.length);
  const role = process.argv.find((arg) => arg.startsWith('--role='))?.slice('--role='.length);
  if (!username || !ROLES.includes(role)) {
    throw new Error(`请提供 --username=<用户名> --role=<${ROLES.join('|')}>`);
  }
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elderly_health_assistant');
  const user = await User.findOneAndUpdate(
    { username },
    { $set: { role, updatedAt: new Date() } },
    { returnDocument: 'after', runValidators: true }
  );
  if (!user) throw new Error('用户不存在');
  console.log(JSON.stringify({ username: user.username, role: user.role, isActive: user.isActive }, null, 2));
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect();
  process.exit(1);
});
