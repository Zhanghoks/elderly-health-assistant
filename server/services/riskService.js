// 风险分级服务 - 规则引擎自动标注，解决"数据集无风险标签、人工标注成本高"问题
//
// 三级风险标签：
//   emergency - 紧急就医：涉及中风/心梗/昏迷等急症，必须立即引导就医
//   high      - 高危警告：涉及用药剂量/禁忌/相互作用等，必须强调遵医嘱
//   normal    - 普通科普：一般健康知识
//
// 标注在入库时自动完成（importDocuments / seedKnowledge），
// 问答时对 emergency 问题强制附加安全提示（不依赖 LLM 自觉）。

// 紧急就医关键词（命中即 emergency）
const EMERGENCY_KEYWORDS = [
  '中风', '脑卒中', '脑梗', '脑出血', '心梗', '心肌梗死', '心肌梗塞',
  '昏迷', '意识不清', '失去意识', '不省人事', '抽搐', '癫痫发作',
  '大出血', '咯血', '呕血', '便血', '黑便',
  '胸痛', '胸口剧痛', '胸部剧痛', '胸口疼痛', '胸部疼痛', '胸口痛',
  '大汗', '出大汗', '胸闷气短', '呼吸困难', '窒息', '噎食', '卡喉',
  '急救', '120', '猝死', '休克', '高烧不退', '严重过敏',
  '口角歪斜', '言语不清', '肢体无力', '偏瘫', '剧烈头痛'
];

// 高危警告关键词（命中即 high）
const HIGH_RISK_KEYWORDS = [
  '剂量', '过量', '加量', '减量', '停药', '换药', '漏服', '补服',
  '禁忌', '禁用', '慎用', '不良反应', '副作用', '相互作用',
  '处方药', '抗生素', '胰岛素', '华法林', '硝酸甘油', '阿司匹林',
  '安眠药', '镇静', '注射', '输液', '手术', '化疗',
  '孕妇', '哺乳期', '肝肾功能不全'
];

// CMedQA 等社区问答的样本过滤规则：剔除个体化诊疗请求
const CMEDQA_EXCLUDE_PATTERNS = [
  /帮我开|开点药|开什么药|开个方子|开处方/,           // 开药请求
  /我(现在|目前)?(正在)?(服用|吃|用).{0,20}(多少|几片|几粒|几毫克)/, // 个体化剂量咨询
  /(给我|帮我)(看看|诊断|确诊)/,                       // 个体化诊断请求
  /(化验单|检查单|报告单|片子|CT|B超|核磁).{0,10}(帮我|给我|麻烦)/ // 报告解读请求
];

// “120”既是急救电话，也出现在血压值（120mmHg、120/80）和食用量（120-200克）里。
// 只有作为拨打、呼叫急救电话出现时，才把“120”计为紧急关键词。
function mentionsEmergencyCall(text) {
  const t = String(text || '');
  if (/^\s*120\s*$/.test(t)) return true;
  if (/(?:拨打|拨通|呼叫|拨|叫|打|联系)\s*120(?!\d)/.test(t)) return true;
  if (/(?<!\d)120\s*(?:急救|救护车)/.test(t)) return true;
  if (/急救电话\s*[:：]?\s*120(?!\d)/.test(t)) return true;
  // 口语里省略动词的呼救，如“马上120”“赶紧120”“救命120”“需要120”。
  // 数值语境（血压、血糖、心率、克数、区间）不算呼救。
  const urgent = /(?:马上|立刻|立即|赶紧|赶快|快|救命|需要)\s*120(?!\d)/g;
  let match;
  while ((match = urgent.exec(t))) {
    const before = t.slice(Math.max(0, match.index - 8), match.index);
    const after = t.slice(match.index + match[0].length, match.index + match[0].length + 8);
    if (/^\s*(mmhg|毫米汞柱|mmol|克|g|次|厘米|cm)/i.test(after)) continue;
    if (/^\s*[-~～—－/至到]\s*\d/.test(after)) continue;
    if (/(血压|收缩压|舒张压|高压|低压|血糖|心率|脉搏|吃|摄入)\D{0,6}$/.test(before)) continue;
    return true;
  }
  return false;
}

// 评估文本的风险等级
function assessRisk(text) {
  const t = String(text || '');

  const emergencyHits = EMERGENCY_KEYWORDS.filter((k) => (k === '120' ? mentionsEmergencyCall(t) : t.includes(k)));
  if (emergencyHits.length > 0) {
    return { riskLevel: 'emergency', matchedKeywords: emergencyHits };
  }

  const highHits = HIGH_RISK_KEYWORDS.filter((k) => t.includes(k));
  if (highHits.length > 0) {
    return { riskLevel: 'high', matchedKeywords: highHits };
  }

  return { riskLevel: 'normal', matchedKeywords: [] };
}

// 风险等级对应的安全提示语
const SAFETY_NOTICES = {
  emergency: '⚠️ 【紧急提示】您描述的情况可能危及生命安全。若正在发生，请立即拨打 120 或前往就近医院急诊，不要等待线上回复。以下信息仅供参考，不能替代急救。',
  high: '⚠️ 【健康安全提示】当前问题涉及用药调整、特殊疾病限制或持续不适，存在个体差异。以下内容仅供参考，请尽快咨询医生或药师；不要自行调整治疗，若症状加重应及时就医。',
  normal: ''
};

function getSafetyNotice(riskLevel) {
  return SAFETY_NOTICES[riskLevel] || '';
}

// CMedQA 样本过滤：命中个体化诊疗请求的样本不入库
function shouldExcludeCMedQA(text) {
  const t = String(text || '');
  return CMEDQA_EXCLUDE_PATTERNS.some((re) => re.test(t));
}

module.exports = {
  assessRisk,
  mentionsEmergencyCall,
  getSafetyNotice,
  shouldExcludeCMedQA,
  EMERGENCY_KEYWORDS,
  HIGH_RISK_KEYWORDS
};
