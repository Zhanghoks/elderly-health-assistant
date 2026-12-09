const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// 用户 MongoDB Schema
const UserSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    minlength: 3
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    match: /.+\@.+\..+/
  },
  password: {
    type: String,
    required: true,
    minlength: 6,
    select: false // 查询时默认不返回密码
  },
  firstName: {
    type: String,
    default: ''
  },
  lastName: {
    type: String,
    default: ''
  },
  age: {
    type: Number,
    default: null
  },
  gender: {
    type: String,
    enum: ['男', '女', '其他'],
    default: '其他'
  },
  phone: {
    type: String,
    default: ''
  },
  isActive: {
    type: Boolean,
    default: true
  },
  role: {
    type: String,
    enum: ['user', 'editor', 'reviewer', 'admin'],
    default: 'user',
    index: true
  },
  // 医学审核资质只保存人工核验登记和证件引用哈希，不保存完整证件号。
  medicalReview: {
    status: { type: String, enum: ['unverified', 'verified', 'rejected'], default: 'unverified' },
    organization: { type: String, default: '' },
    professionalTitle: { type: String, default: '' },
    credentialHash: { type: String, default: '', select: false },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: undefined },
    verifiedAt: Date,
    note: { type: String, default: '' }
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// 密码加密中间件 - 保存前自动加密
UserSchema.pre('save', async function(next) {
  // 只在密码被修改时才加密
  if (!this.isModified('password')) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    this.updatedAt = Date.now();
    next();
  } catch (error) {
    next(error);
  }
});

// 比较密码方法
UserSchema.methods.comparePassword = async function(plainPassword) {
  return await bcrypt.compare(plainPassword, this.password);
};

// 获取用户信息（不包含密码）
UserSchema.methods.toJSON = function() {
  const user = this.toObject();
  delete user.password;
  if (user.medicalReview) delete user.medicalReview.credentialHash;
  return user;
};

// 创建索引
UserSchema.index({ username: 1 });
UserSchema.index({ email: 1 });

module.exports = mongoose.model('User', UserSchema);
