// 本地无 MongoDB 时的演示态内存存储（仅在非生产环境且数据库未连接时启用）
// 当 MongoDB 正常连接（mongoose.connection.readyState === 1）时，所有控制器完全走真实数据库。
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

function offsetDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function isoDateOffset(days) {
  return offsetDate(days).toISOString().slice(0, 10);
}

function isDemoFallbackActive() {
  return process.env.NODE_ENV !== 'production' && mongoose.connection.readyState !== 1;
}

const DEMO_USER_ID = 'demo-user-001';
const ADMIN_USER_ID = 'demo-admin-001';

const demoPasswordHash = bcrypt.hashSync('123456', 10);
const adminPasswordHash = bcrypt.hashSync('Admin@12345', 10);

const users = [
  {
    _id: DEMO_USER_ID,
    username: 'demo',
    email: 'demo@kangban.local',
    password: demoPasswordHash,
    firstName: '张大爷',
    lastName: '',
    age: 68,
    gender: '男',
    phone: '13800138000',
    isActive: true,
    role: 'user',
    medicalReview: { status: 'unverified' },
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    _id: ADMIN_USER_ID,
    username: 'admin',
    email: 'admin@kangban.local',
    password: adminPasswordHash,
    firstName: '管理员',
    lastName: '',
    age: 42,
    gender: '女',
    phone: '13900139000',
    isActive: true,
    role: 'admin',
    medicalReview: {
      status: 'verified',
      organization: '康伴老年健康管理中心',
      professionalTitle: '副主任医师',
      verifiedAt: new Date(),
      note: '本地演示预置核验'
    },
    createdAt: new Date(),
    updatedAt: new Date()
  }
];

const drugs = [
  {
    _id: 'drug-1',
    drugName: '阿司匹林',
    category: '抗血栓药',
    activeIngredient: '乙酰水杨酸',
    description: '阿司匹林是一种常见的解热镇痛药，小剂量常用于预防心脑血管血栓形成。',
    indications: '用于预防心肌梗塞和缺血性脑卒中（需医生评估后使用），以及轻中度疼痛缓解。',
    dosageInfo: '心脑血管预防小剂量一般为 75-100mg，每日 1 次，肠溶片建议空腹整片吞服。',
    sideEffects: '可能出现胃部不适、恶心；严重者可引起消化道出血（如黑便）。',
    contraindications: '对水杨酸类过敏、活动性消化性溃疡、出血倾向患者禁用。',
    interactions: '与其他抗凝血药（如华法林）或抗血小板药合用可能增加出血风险。',
    storageConditions: '密封、阴凉干燥处保存。',
    manufacturer: '拜耳 / 国产多品牌'
  },
  {
    _id: 'drug-2',
    drugName: '降压灵',
    category: '降压药',
    activeIngredient: '复方降压成分',
    description: '用于辅助降低血压的常用降压制剂。',
    indications: '用于轻中度高血压的日常控制。',
    dosageInfo: '一般为 1-2 粒，每日 2-3 次，请严格遵医嘱服用。',
    sideEffects: '偶见头晕、乏力或轻度嗜睡。',
    contraindications: '对本品成分过敏者禁用；低血压患者慎用。',
    interactions: '与其他降压药联用需由医生评估剂量，避免低血压。',
    storageConditions: '密封保存，避免高温潮湿。',
    manufacturer: '中医药品生产企业'
  },
  {
    _id: 'drug-3',
    drugName: '氨氯地平',
    category: '降压药（钙通道阻滞剂）',
    activeIngredient: '苯磺酸氨氯地平',
    description: '长效二氢吡啶类钙通道阻滞剂，平稳降压 24 小时，适合老年高血压患者。',
    indications: '用于原发性高血压及慢性稳定性心绞痛。',
    dosageInfo: '通常起始 5mg，每日 1 次，晨起固定时间服用；漏服若近下次服药时间则跳过，勿加倍。',
    sideEffects: '常见下肢轻度水肿、面部潮红、头痛或乏力。',
    contraindications: '对二氢吡啶类过敏、严重低血压或主动脉瓣重度狭窄患者禁用。',
    interactions: '合用强效 CYP3A4 抑制剂可能升高血药浓度，服药期间不宜大量饮用西柚汁。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '辉瑞 / 华润双鹤等多品牌'
  },
  {
    _id: 'drug-4',
    drugName: '二甲双胍',
    category: '降糖药',
    activeIngredient: '盐酸二甲双胍',
    description: '2 型糖尿病一线基础口服降糖药，单独使用一般不易引发低血糖。',
    indications: '用于单纯饮食和运动控制血糖不佳的 2 型糖尿病患者。',
    dosageInfo: '普通片一般 500mg 随餐或餐后服用，以减少胃肠道不适；缓释片需整片吞服勿掰开。',
    sideEffects: '初期常见恶心、腹胀、腹泻等消化道反应，长期服用需关注维生素 B12 水平。',
    contraindications: '严重肾功能不全（eGFR <30）、急慢性代谢性酸中毒患者禁用。',
    interactions: '做含碘造影剂检查前需咨询医生是否暂时停药；避免过量饮酒以防乳酸酸中毒。',
    storageConditions: '密闭、干燥处保存。',
    manufacturer: '中美上海施贵宝等多品牌'
  },
  {
    _id: 'drug-5',
    drugName: '阿托伐他汀',
    category: '调脂药（他汀类）',
    activeIngredient: '阿托伐他汀钙',
    description: '强效降胆固醇与稳定动脉粥样硬化斑块的他汀类药物。',
    indications: '用于高胆固醇血症、冠心病及脑卒中的二级预防。',
    dosageInfo: '常见 10-20mg，每日 1 次，晚间或固定时间口服，不可自行停药。',
    sideEffects: '偶见转氨酶轻度升高、肌肉酸痛或乏力；出现明显肌痛需就医查肌酸激酶。',
    contraindications: '活动性肝病、原因不明的血清转氨酶持续升高者禁用。',
    interactions: '不宜大量食用西柚（葡萄柚）；合用某些抗生素或抗真菌药需咨询医生。',
    storageConditions: '密闭保存，避光防潮。',
    manufacturer: '辉瑞 / 嘉林药业等多品牌'
  },
  {
    _id: 'drug-6',
    drugName: '硝酸甘油',
    category: '急救抗心绞痛药',
    activeIngredient: '硝酸甘油',
    description: '扩张冠状动脉的速效急救药，冠心病患者应随身携带。',
    indications: '用于冠心病心绞痛急性发作的紧急缓解。',
    dosageInfo: '发作时立即坐下或半卧，舌下含服 1 片（0.5mg），5 分钟不缓解可再含 1 片，最多 3 次；持续不缓解立即打 120。',
    sideEffects: '搏动性头痛、面红、心悸及体位性低血压（站立易晕倒，故须坐位含服）。',
    contraindications: '严重低血压、肥厚型梗阻性心肌病、颅内压增高者禁用；严禁与西地那非类药物同服。',
    interactions: '与降压药、酒精同用会加重低血压风险；不可与 PDE5 抑制剂联用。',
    storageConditions: '避光棕色玻璃瓶密封保存，开启后注意有效期（一般 3-6 个月效价下降）。',
    manufacturer: '北京益民等多品牌'
  },
  {
    _id: 'drug-7',
    drugName: '复合维生素B',
    category: '维生素类',
    activeIngredient: '维生素 B1、B2、B6、B12 等',
    description: '补充多种 B 族水溶性维生素，支持神经系统与能量代谢。',
    indications: '用于预防和治疗 B 族维生素缺乏引起的营养不良、口腔炎及倦怠。',
    dosageInfo: '一般 1-2 片，每日 1 次，饭后温水送服。',
    sideEffects: '常规剂量安全性高，服后尿液可能呈亮黄色属正常现象。',
    contraindications: '对本品任何成分过敏者禁用。',
    interactions: '大剂量维生素 B6 可能影响左旋多巴疗效，帕金森患者需咨询医生。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '多个品牌生产'
  },
  {
    _id: 'drug-8',
    drugName: '钙补充剂',
    category: '矿物质类（碳酸钙 D3）',
    activeIngredient: '碳酸钙 + 维生素 D3',
    description: '老年人常用的钙与维生素 D 联合补充剂，有助于维护骨密度。',
    indications: '用于老年钙缺乏及骨质疏松的辅助预防与基础补充。',
    dosageInfo: '一般每次元素钙 500-600mg，随餐或餐后服用更利于碳酸钙吸收。',
    sideEffects: '部分老年人可能出现轻度便秘或腹胀，可多饮水、多吃膳食纤维。',
    contraindications: '高钙血症、高尿钙症及含钙肾结石患者慎用或禁用。',
    interactions: '不宜与四环素类、左甲状腺素或铁剂同时服用，需间隔 2 小时以上。',
    storageConditions: '密封、干燥处保存。',
    manufacturer: '惠氏 / 朗迪等多品牌'
  },
  {
    _id: 'drug-9',
    drugName: '人参',
    category: '滋补品',
    activeIngredient: '人参皂苷等',
    description: '传统补气滋补药材，老年人进补前应结合血压与体质评估。',
    indications: '用于气虚乏力、体弱倦怠的调理。',
    dosageInfo: '一般 3-6 克煎服或泡饮，不宜过量长期盲目服用。',
    sideEffects: '过量或阴虚火旺者可能出现失眠、烦躁、血压波动或鼻出血。',
    contraindications: '血压未控制平稳的高血压患者、实热证或发热患者慎用。',
    interactions: '可能减弱华法林抗凝作用或影响降糖药波动，服慢性病药物者需咨询医生。',
    storageConditions: '阴凉干燥、防蛀密封保存。',
    manufacturer: '天然采集或规范炮制'
  }
];

const todayStr = isoDateOffset(0);
const yesterdayStr = isoDateOffset(-1);
const twoDaysAgoStr = isoDateOffset(-2);

const reminders = [
  {
    _id: 'rem-demo-1',
    userId: DEMO_USER_ID,
    medicationName: '苯磺酸氨氯地平片',
    dosage: '1片 (5mg)',
    frequency: '每日1次',
    startTime: offsetDate(-7),
    endTime: offsetDate(30),
    reminderTimes: ['07:30'],
    instructions: '晨起温白开水整片送服，服药后注意测血压',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    _id: 'rem-demo-2',
    userId: DEMO_USER_ID,
    medicationName: '阿托伐他汀钙片',
    dosage: '1片 (20mg)',
    frequency: '每日1次',
    startTime: offsetDate(-7),
    endTime: offsetDate(30),
    reminderTimes: ['21:00'],
    instructions: '睡前服用，避免同时大量食用西柚',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date()
  }
];

const dietPlans = [
  {
    _id: 'diet-demo-1',
    userId: DEMO_USER_ID,
    planDate: new Date(`${todayStr}T08:00:00`),
    breakfast: { description: '燕麦粥、水煮蛋1个、无糖豆浆', calories: 380, protein: 18, fat: 10, carbs: 52 },
    lunch: { description: '杂粮饭、清蒸鲈鱼、蒜蓉西兰花', calories: 580, protein: 34, fat: 16, carbs: 68 },
    dinner: { description: '小米粥、豆腐炒青菜、少盐木耳', calories: 420, protein: 20, fat: 11, carbs: 56 },
    snacks: { description: '低脂牛奶 250ml、苹果半个', calories: 190, protein: 8, fat: 4, carbs: 28 },
    caloriesTarget: 1800,
    notes: '低盐少油，全天饮水约 1600ml',
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    _id: 'diet-demo-2',
    userId: DEMO_USER_ID,
    planDate: new Date(`${yesterdayStr}T08:00:00`),
    breakfast: { description: '全麦馒头、牛奶、蒸南瓜', calories: 360, protein: 15, fat: 8, carbs: 54 },
    lunch: { description: '糙米饭、鸡胸肉炒时蔬、冬瓜汤', calories: 550, protein: 32, fat: 14, carbs: 65 },
    dinner: { description: '蔬菜面条、白灼菜心', calories: 430, protein: 16, fat: 9, carbs: 66 },
    snacks: { description: '酸奶 150g、核桃 2 个', calories: 180, protein: 7, fat: 8, carbs: 18 },
    caloriesTarget: 1800,
    notes: '晚餐清淡为主',
    createdAt: new Date(),
    updatedAt: new Date()
  }
];

const exercisePlans = [
  {
    _id: 'ex-demo-1',
    userId: DEMO_USER_ID,
    planDate: new Date(`${todayStr}T09:00:00`),
    activityType: '散步',
    duration: 35,
    distance: 2.4,
    caloriesBurned: 140,
    intensity: '低',
    completed: true,
    notes: '清晨公园快走慢步交替，微微出汗',
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    _id: 'ex-demo-2',
    userId: DEMO_USER_ID,
    planDate: new Date(`${yesterdayStr}T16:30:00`),
    activityType: '太极拳',
    duration: 30,
    distance: 0,
    caloriesBurned: 180,
    intensity: '中',
    completed: true,
    notes: '练习简化太极拳，提升下肢平衡',
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    _id: 'ex-demo-3',
    userId: DEMO_USER_ID,
    planDate: new Date(`${twoDaysAgoStr}T09:00:00`),
    activityType: '散步',
    duration: 30,
    distance: 2.0,
    caloriesBurned: 120,
    intensity: '低',
    completed: false,
    notes: '饭后一小时散步',
    createdAt: new Date(),
    updatedAt: new Date()
  }
];

const conversations = [];

let idSeq = 100;
const nextId = (prefix) => `${prefix}-${Date.now()}-${idSeq++}`;

function sanitizeUser(u) {
  if (!u) return null;
  const { password, ...rest } = u;
  return rest;
}

module.exports = {
  isDemoFallbackActive,
  sanitizeUser,
  users,
  drugs,
  reminders,
  dietPlans,
  exercisePlans,
  conversations,
  nextId
};
