import config from './web-config.js';
import { summarize } from './counts.js';

const base = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents`;
const labels = { made: '만들었어요', test: '써주세요', need: '필요해요', free: '자유게시판', all: '전체' };

// Project only fields needed for totals. Document names are used for pagination and subcollections.
async function* records(collectionId, fields, parent = '') {
  const query = {
    select: { fields: fields.map(fieldPath => ({ fieldPath })) },
    from: [{ collectionId }],
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: 50,
  };
  if (!parent) query.where = {
    fieldFilter: { field: { fieldPath: 'deleted' }, op: 'EQUAL', value: { booleanValue: false } },
  };
  for (;;) {
    const response = await fetch(base + parent + ':runQuery?key=' + encodeURIComponent(config.apiKey), {
      method: 'POST', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: query }),
    });
    if (!response.ok) throw new Error('Query failed');
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.some(row => row.error)) throw new Error('Invalid result');
    const docs = rows.filter(row => row.document).map(row => row.document);
    yield* docs;
    if (docs.length < query.limit) break;
    query.startAt = { values: [{ referenceValue: docs.at(-1).name }], before: false };
  }
}

async function read() {
  const posts = [];
  for await (const { name, fields } of records('posts', ['type', 'createdAt', 'viewCount', 'commentCount'])) {
    const comments = [];
    if (Number(fields.commentCount.integerValue)) {
      const id = name.split('/').at(-1);
      for await (const row of records('comments', ['createdAt', 'parentId'], '/posts/' + encodeURIComponent(id))) {
        comments.push({ time: row.fields.createdAt.timestampValue, reply: !!row.fields.parentId?.stringValue });
      }
    }
    posts.push({ comments, time: fields.createdAt.timestampValue, type: fields.type.stringValue,
      views: Number(fields.viewCount?.integerValue ?? 0) });
  }
  return summarize(posts, Date.now());
}

function addRow(id, ...values) {
  const row = document.getElementById(id).insertRow();
  for (const value of values) row.insertCell().textContent = value.toLocaleString('ko-KR');
}

const status = document.getElementById('status');
try {
  const { periods, types, discussed, answered, viewed } = await read();
  for (const p of periods) addRow('periods', p.label, p.posts, p.comments, p.replies);
  for (const t of types) addRow('types', labels[t.type], t.posts, t.views, t.comments, t.replies);
  document.getElementById('coverage').textContent =
    `조회된 글 ${viewed}개 · 댓글이 달린 글 ${discussed}개 · 답글이 달린 글 ${answered}개`;
  status.textContent = new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) + ' 기준';
  document.getElementById('report').hidden = false;
} catch {
  status.textContent = '통계를 불러올 수 없습니다. 잠시 후 새로고침해 주세요.';
}
