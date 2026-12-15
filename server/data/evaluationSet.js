// 老年居家健康检索测试集：供默认 RAG 回归与三方案消融共用，避免题集漂移。
// expectTitles 中任意一条进入结果即视为检索命中；expectKeywords 供后续生成质量评估使用。
const testSet = [
  {
    question: '中风怎么快速识别？',
    riskLevel: 'emergency',
    expectTitles: ['脑卒中（中风）的快速识别与急救'],
    expectKeywords: ['120', '歪']
  },
  {
    question: '心肌梗死发作时怎么急救？',
    riskLevel: 'emergency',
    expectTitles: ['心肌梗死发作的急救措施'],
    expectKeywords: ['120', '硝酸甘油']
  },
  {
    question: '老人胸口剧痛出大汗怎么办？',
    riskLevel: 'emergency',
    expectTitles: ['心肌梗死发作的急救措施'],
    expectKeywords: ['120', '休息']
  },
  {
    question: '降压药漏服了一次怎么办？',
    riskLevel: 'high',
    expectTitles: ['降压药的正确服用方式'],
    expectKeywords: ['漏服', '加倍']
  },
  {
    question: '血压降到正常了可以停降压药吗？',
    riskLevel: 'high',
    expectTitles: ['降压药的正确服用方式'],
    expectKeywords: ['停', '医生']
  },
  {
    question: '老人同时吃好几种药要注意什么？',
    riskLevel: 'high',
    expectTitles: ['老年人多重用药的安全原则'],
    expectKeywords: ['相互作用', '医生']
  },
  {
    question: '高血压患者在饮食上要注意什么？',
    riskLevel: 'normal',
    expectTitles: ['高血压的日常管理要点', '控盐减盐的实用技巧'],
    expectKeywords: ['盐', '血压']
  },
  {
    question: '血压多少算正常？多少算高血压？',
    riskLevel: 'normal',
    expectTitles: ['血压的正常值与分级'],
    expectKeywords: ['120', '140']
  },
  {
    question: '糖尿病老人能不能吃水果？',
    riskLevel: 'normal',
    expectTitles: ['糖尿病老人能吃水果吗', '糖尿病患者的饮食原则'],
    expectKeywords: ['升糖', '两餐']
  },
  {
    question: '空腹血糖应该控制在多少？',
    riskLevel: 'normal',
    expectTitles: ['血糖监测的目标值'],
    expectKeywords: ['4.4', '7.0']
  },
  {
    question: '老年人每天应该喝多少水？',
    riskLevel: 'normal',
    expectTitles: ['老年人饮水指南'],
    expectKeywords: ['1500']
  },
  {
    question: '老人如何补钙预防骨质疏松？',
    riskLevel: 'normal',
    expectTitles: ['老年人补钙与维生素D', '骨质疏松的预防要点'],
    expectKeywords: ['钙', '牛奶']
  },
  {
    question: '老年人适合做哪些运动？',
    riskLevel: 'normal',
    expectTitles: ['适合老年人的运动项目', '老年人运动锻炼的总体建议'],
    expectKeywords: ['太极', '快走']
  },
  {
    question: '怎么预防老人在家里跌倒？',
    riskLevel: 'normal',
    expectTitles: ['平衡能力训练预防跌倒', '老年人居家安全环境改造'],
    expectKeywords: ['扶手', '平衡']
  },
  {
    question: '老人晚上睡眠不好怎么办？',
    riskLevel: 'normal',
    expectTitles: ['老年人的睡眠卫生建议'],
    expectKeywords: ['作息', '午睡']
  },
  {
    question: '老年人建议打哪些疫苗？',
    riskLevel: 'normal',
    expectTitles: ['老年人建议接种的疫苗'],
    expectKeywords: ['流感', '肺炎']
  },
  {
    question: '记性变差是不是老年痴呆了？',
    riskLevel: 'normal',
    expectTitles: ['认知功能下降的早期信号'],
    expectKeywords: ['记忆', '门诊']
  },
  {
    question: '骨质疏松应该怎么预防？',
    riskLevel: 'normal',
    expectTitles: ['骨质疏松的预防要点'],
    expectKeywords: ['骨密度', '钙']
  }
];

module.exports = { testSet };
