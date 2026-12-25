import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, increment, limit, query, serverTimestamp,
  setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';

const address = /^(127\.0\.0\.1|localhost):([1-9]\d{0,4})$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? '');
if (!address || Number(address[2]) > 65535) {
  throw new Error('로컬 Firestore 에뮬레이터의 FIRESTORE_EMULATOR_HOST 주소와 포트가 필요합니다.');
}

// 공유 에뮬레이터를 초기화하지 않고 실행마다 고유한 예시 계정과 문서를 쓴다.
const run = randomUUID().slice(0, 8);
let env, guest, maker, reader;
const google = { email_verified: true, firebase: { sign_in_provider: 'google.com' } };

function account(label, token = google) {
  const id = 'example-' + label + '-' + run;
  const name = '예시' + label + run;
  const db = env.authenticatedContext(id, token).firestore();
  return { db, author: { id, name } };
}

function register({ db, author: { id, name } }, nickname = name) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'profiles', id), { name: nickname });
  batch.set(doc(db, 'names', nickname.toLowerCase()), { uid: id });
  return batch.commit();
}

before(async () => {
  setLogLevel('error');
  env = await initializeTestEnvironment({
    projectId: 'demo-moadeck',
    firestore: {
      host: address[1], port: Number(address[2]),
      rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
    },
  });
  guest = env.unauthenticatedContext().firestore();
  maker = account('Maker');
  reader = account('User');
  await assertSucceeds(register(maker));
  await assertSucceeds(register(reader));
});

after(async () => env?.cleanup());

function post(fields = {}) {
  return {
    author: maker.author, type: 'made', title: '예시 캘린더', body: '예시 일정을 관리해요.',
    url: 'https://example.com/calendar', feedback: '', tags: ['달력'],
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), deleted: false,
    commentCount: 0, lastCommentAt: null, lastCommentId: null, ...fields,
  };
}

async function publish(fields) {
  const ref = doc(collection(maker.db, 'posts'));
  await assertSucceeds(setDoc(ref, post(fields)));
  return ref;
}

function comment(user, postId, fields = {}, metadata = {}) {
  const parent = doc(user.db, 'posts', postId);
  const ref = doc(collection(parent, 'comments'));
  const data = { author: user.author, body: '예시 댓글', parentId: null, createdAt: serverTimestamp(), ...fields };
  const update = {
    commentCount: increment(1), lastCommentId: ref.id, lastCommentAt: serverTimestamp(), ...metadata,
  };
  const batch = writeBatch(user.db);
  batch.set(ref, data);
  batch.update(parent, update);
  return { ref, data, update, batch };
}

test('이메일을 확인한 Google 및 이메일 계정만 닉네임과 프로필을 함께 등록한다', async () => {
  const member = account('New');
  const { id, name } = member.author;
  await assertFails(register({ ...member, db: guest }));
  await assertFails(register(account('Mail', { ...google, email_verified: false })));
  const password = { ...google, firebase: { sign_in_provider: 'password' } };
  await assertFails(register(account('No', { ...password, email_verified: false })));
  await assertSucceeds(register(account('Mail', password)));
  await assertFails(register(account('Other', { ...google, firebase: { sign_in_provider: 'custom' } })));
  await assertFails(setDoc(doc(member.db, 'profiles', id), { name }));
  await assertFails(setDoc(doc(member.db, 'names', name.toLowerCase()), { uid: id }));
  await assertFails(register(member, '예시 닉네임'));
  await assertFails(register(member, maker.author.name.toLowerCase()));
  await assertSucceeds(register(member));
  await assertFails(register(member, '예시수정' + run));
});

test('개인 프로필과 저장함은 본인만 볼 수 있다', async () => {
  const postRef = await publish();
  const profile = 'profiles/' + reader.author.id;
  const save = profile + '/saves/' + postRef.id;
  const ownerSave = doc(reader.db, save);
  await assertSucceeds(getDoc(doc(reader.db, profile)));
  await assertFails(getDocs(query(collection(reader.db, 'profiles'), limit(1))));
  await assertSucceeds(setDoc(ownerSave, { createdAt: serverTimestamp() }));
  await assertSucceeds(getDocs(collection(reader.db, profile, 'saves')));
  for (const db of [guest, maker.db]) {
    await assertFails(getDoc(doc(db, profile)));
    await assertFails(getDoc(doc(db, save)));
    await assertFails(getDocs(query(collection(db, profile, 'saves'), limit(1))));
    await assertFails(deleteDoc(doc(db, save)));
  }
  await assertSucceeds(deleteDoc(ownerSave));
  await assertFails(setDoc(doc(maker.db, save), { createdAt: serverTimestamp() }));
});

test('글 작성자를 사칭하거나 생성 시각과 활동 수치를 임의로 쓸 수 없다', async () => {
  const create = (db, fields) => setDoc(doc(collection(db, 'posts')), post(fields));
  await assertFails(create(guest));
  await assertFails(create(reader.db));
  await assertFails(setDoc(doc(maker.db, 'posts', 'invalid'), post()));
  await assertFails(create(maker.db, { author: { ...maker.author, name: reader.author.name } }));
  await assertFails(create(maker.db, { author: { ...maker.author, email: 'example@example.com' } }));
  await assertFails(create(maker.db, { createdAt: Timestamp.fromMillis(0) }));
  await assertFails(create(maker.db, { commentCount: 1 }));
  await assertFails(create(maker.db, { views: 500 }));
});

test('네 글 유형, 필수 입력과 길이, 스크립트 주소 등 잘못된 링크를 검사한다', async () => {
  await publish();
  await publish({ type: 'test', feedback: '예시 일정 추가는 어때요?' });
  await publish({ type: 'need', url: '' });
  await publish({ type: 'free', url: '' });
  for (const invalid of [
    { type: 'other' }, { type: 'test', feedback: '' }, { url: '' },
    { url: 'javascript:alert(1)' }, { url: 'data:text/html,<script>alert(1)</script>' },
    { url: 'https://example@example.com' }, { url: 'https://example.com/' + 'a'.repeat(2048) },
    { title: '가'.repeat(101) }, { body: '가'.repeat(5001) }, { feedback: '가'.repeat(301) },
    { tags: ['예시1', '예시2', '예시3', '예시4', '예시5'] }, { tags: ['<예시>'] },
  ]) {
    await assertFails(setDoc(doc(collection(maker.db, 'posts')), post(invalid)));
  }
});

test('비회원은 공개 글만 50개까지 조회하며 작성자만 수정하거나 숨긴다', async () => {
  const ref = await publish();
  const posts = collection(guest, 'posts');
  const active = query(posts, where('deleted', '==', false));
  await assertSucceeds(getDoc(doc(guest, ref.path)));
  await assertSucceeds(getDocs(query(active, limit(50))));
  await assertFails(getDocs(query(active, limit(51))));
  await assertFails(getDocs(active));
  await assertFails(getDocs(query(posts, limit(50))));
  const edit = { title: '예시 수정', updatedAt: serverTimestamp() };
  const hide = { deleted: true, updatedAt: serverTimestamp() };
  await assertFails(updateDoc(doc(reader.db, ref.path), edit));
  await assertFails(updateDoc(doc(reader.db, ref.path), hide));
  await assertFails(updateDoc(ref, { ...edit, author: reader.author }));
  await assertFails(updateDoc(ref, { ...edit, url: 'javascript:alert(1)' }));
  await assertSucceeds(updateDoc(ref, edit));
  await assertFails(deleteDoc(ref));
  await assertSucceeds(updateDoc(ref, hide));
  await assertFails(getDoc(doc(guest, ref.path)));
  await assertFails(comment(reader, ref.id).batch.commit());
});

test('댓글과 원글의 댓글 수·시각·ID가 같은 일괄 쓰기에 있어야 한다', async () => {
  const ref = await publish();
  const single = comment(reader, ref.id);
  await assertFails(setDoc(single.ref, single.data));
  await assertFails(updateDoc(doc(reader.db, ref.path), single.update));
  await assertFails(comment(reader, ref.id, { author: maker.author }).batch.commit());
  await assertFails(comment(reader, ref.id, { body: '가'.repeat(1001) }).batch.commit());
  await assertFails(comment(reader, ref.id, {}, { commentCount: increment(2) }).batch.commit());
  await assertFails(comment(reader, ref.id, {}, { title: '예시 수정' }).batch.commit());
  await assertFails(comment(reader, ref.id, {}, { lastCommentAt: Timestamp.fromMillis(0) }).batch.commit());
  const valid = comment(reader, ref.id);
  await assertSucceeds(valid.batch.commit());
  const metadata = (await getDoc(ref)).data();
  assert.equal(metadata.commentCount, 1);
  assert.equal(metadata.lastCommentId, valid.ref.id);
  assert.ok(metadata.lastCommentAt.isEqual((await getDoc(valid.ref)).data().createdAt));
  await assertFails(updateDoc(valid.ref, { body: '예시 수정' }));
  await assertFails(deleteDoc(valid.ref));
});

test('같은 글의 최상위 댓글에만 답글을 달고 공개 댓글을 50개까지 읽는다', async () => {
  const first = await publish();
  const second = await publish();
  const root = comment(reader, first.id);
  await assertSucceeds(root.batch.commit());
  const answer = { parentId: root.ref.id, body: '예시 제작자 답변' };
  await assertFails(comment(maker, second.id, answer).batch.commit());
  const reply = comment(maker, first.id, answer);
  await assertSucceeds(reply.batch.commit());
  await assertFails(comment(reader, first.id, { parentId: reply.ref.id }).batch.commit());
  const comments = collection(guest, first.path, 'comments');
  const results = await assertSucceeds(getDocs(query(comments, limit(50))));
  assert.equal(results.size, 2);
  await assertFails(getDocs(query(comments, limit(51))));
  await assertFails(getDocs(comments));
  await assertSucceeds(updateDoc(first, { deleted: true, updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(guest, root.ref.path)));
  await assertFails(getDocs(query(comments, limit(50))));
});

test('공개 글은 비회원과 다른 회원만 조회수를 한 번에 1씩 올릴 수 있다', async () => {
  const own = await publish();
  const ref = doc(guest, own.path);
  const add = { viewCount: increment(1) };
  await assertFails(updateDoc(own, add));
  await assertFails(updateDoc(ref, { ...add, title: '다른 제목' }));
  await assertFails(updateDoc(ref, { viewCount: 9 }));
  await assertSucceeds(updateDoc(ref, add));
  await assertSucceeds(updateDoc(doc(reader.db, own.path), add));
  assert.equal((await getDoc(ref)).data().viewCount, 2);
  await assertFails(updateDoc(ref, { viewCount: 0 }));
  await assertSucceeds(updateDoc(own, { deleted: true, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, add));
});

test('일별 합계는 당일 비회원 증가만 허용하고 전날 20건 이상만 공개한다', async () => {
  const today = Math.floor((Date.now()+32400000)/86400000);
  const path = 'dailyCounts/' + today + '/metrics/';
  const yesterday = 'dailyCounts/' + (today-1) + '/metrics/';
  const counter = doc(guest,path+'enter');
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await deleteDoc(doc(db,path+'enter'));
    await setDoc(doc(db,yesterday+'enter'), {total:20});
    await setDoc(doc(db,yesterday+'hidden'), {total:19});
  });
  await assertSucceeds(setDoc(counter,{total:increment(1)},{merge:true}));
  await assertSucceeds(updateDoc(counter,{total:increment(2)}));
  await assertFails(updateDoc(counter,{total:increment(-1)}));
  await assertFails(updateDoc(counter,{total:increment(101)}));
  await assertFails(updateDoc(counter,{total:increment(1),email:'secret'}));
  await assertFails(setDoc(doc(guest,path+'unknown'),{total:1}));
  await assertFails(setDoc(doc(maker.db,path+'visible'),{total:1}));
  await assertFails(setDoc(doc(guest,yesterday+'enter'),{total:21}));
  await assertFails(getDoc(counter));
  const totals = p => getDocs(query(collection(guest,p.slice(0,-1)),where('total','>=',20),limit(200)));
  await assertFails(totals(path));
  await assertFails(getDocs(collection(guest,yesterday.slice(0,-1))));
  const result = await assertSucceeds(totals(yesterday));
  assert.deepEqual(result.docs.map(d => d.id),['enter']);
});
