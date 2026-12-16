const test = require('node:test');
const assert = require('node:assert/strict');
const { rerank, isReviewOverdue, downweightOverdueCandidates } = require('../services/ragService');

const past = new Date(Date.now() - 7 * 86400000);
const future = new Date(Date.now() + 30 * 86400000);

function candidates() {
  return [
    { _id: 'overdue', title: '血压管理旧版', content: '血压 管理', category: '慢病管理', authority: 3, score: 10, nextReviewAt: past },
    { _id: 'current', title: '血压管理新版', content: '血压 管理', category: '慢病管理', authority: 3, score: 8, nextReviewAt: future },
    { _id: 'nodate', title: '血压常识', content: '血压', category: '慢病管理', authority: 2, score: 6 }
  ];
}

test('过期判断只看下次复审日期是否已到', () => {
  assert.equal(isReviewOverdue({ nextReviewAt: past }), true);
  assert.equal(isReviewOverdue({ nextReviewAt: future }), false);
  assert.equal(isReviewOverdue({}), false);
  assert.equal(isReviewOverdue({ nextReviewAt: '不是日期' }), false);
});

test('普通咨询重排：过期条目排序分减半，排到在期条目之后', () => {
  const result = rerank('血压管理', candidates(), 3, 'normal');
  const overdue = result.find((doc) => doc._id === 'overdue');
  assert.equal(overdue.reviewOverdue, true);
  assert.equal(result[0]._id, 'current');
  assert.ok(result.some((doc) => doc._id === 'overdue'), '过期条目只降权，不下线');
});

test('没有复审日期的条目排序不受影响', () => {
  const before = rerank('血压管理', candidates().map(({ nextReviewAt, ...doc }) => doc), 3, 'normal');
  assert.deepEqual(before.map((doc) => doc._id), ['overdue', 'current', 'nodate']);
});

test('高风险问题不在重排里重复降权（过期条目已在候选阶段排除）', () => {
  const result = rerank('血压管理', candidates(), 3, 'high');
  assert.equal(result.some((doc) => doc.reviewOverdue), false);
});

test('不重排的候选列表：普通咨询降权并重新排序，紧急问题保持原顺序', () => {
  const normal = downweightOverdueCandidates(candidates(), 'normal');
  assert.equal(normal[0]._id, 'current');
  assert.equal(normal.find((doc) => doc._id === 'overdue').score, 5);
  const emergency = downweightOverdueCandidates(candidates(), 'emergency');
  assert.deepEqual(emergency.map((doc) => doc._id), ['overdue', 'current', 'nodate']);
  assert.equal(emergency[0].score, 10);
});
