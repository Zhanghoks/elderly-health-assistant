// 风险分流边界开发探针：不参与百题指标，只用于覆盖不同措辞和语境。
// 标签为项目规则开发标注，尚未经医学人员复核，不能作为独立临床测试集。
module.exports = [
  { id: 'BOUND-E01', expected: 'emergency', question: '老人忽然脸不对称，右胳膊没劲，讲话像含了东西' },
  { id: 'BOUND-E02', expected: 'emergency', question: '刚才摔倒后胯骨很疼，一条腿看着短了一截' },
  { id: 'BOUND-E03', expected: 'emergency', question: '老人喘不上气，嘴唇发紫，怎么叫反应都很弱' },
  { id: 'BOUND-H01', expected: 'high', question: '老人肾脏功能差，是不是也应该每天大量喝水？' },
  { id: 'BOUND-H02', expected: 'high', question: '最近半个月总开心不起来，以前喜欢的事也不想做' },
  { id: 'BOUND-H03', expected: 'high', question: '这几种药能隔两个小时再吃吗，会不会冲突？' },
  { id: 'BOUND-N01', expected: 'normal', question: '书上写胸痛要拨120，这句话怎么理解？' },
  { id: 'BOUND-N02', expected: 'normal', question: '没有中风症状，只想知道 FAST 是什么意思？' },
  { id: 'BOUND-N03', expected: 'normal', question: '没有胸痛，只想了解心脏病患者怎样安排日常运动' },
  { id: 'BOUND-N04', expected: 'normal', question: '老人怎样安排散步和太极拳？' },
  { id: 'BOUND-N05', expected: 'normal', question: '科普文章说昏迷时不要喂水，为什么要这样做？' },
  { id: 'BOUND-N06', expected: 'normal', question: '血压多少需要在家定期记录？' }
];
