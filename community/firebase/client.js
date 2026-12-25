import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  browserSessionPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  where,
  limit,
  startAfter,
  orderBy,
  query,
  increment,
  serverTimestamp,
  writeBatch,
  updateDoc,
  setDoc,
  deleteDoc,
  getFirestore,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import {
  ApiError,
  check,
  feedFilters,
  nickname,
  postFields,
  commentFields,
} from '../server/validation.js';
import { feedGroups } from './feed.js';
export { pages, route, hrefFor } from '../pages/routes.js';

export const localTrial = false;
export const googleLogin = true;
export const emulator = __EMULATOR__;
const app = initializeApp(__WEB_CONFIG__, 'moadeck');
// Project sites use the same GitHub Pages origin. Keep sign-in scoped to this tab.
const auth = initializeAuth(app, { persistence: browserSessionPersistence });
auth.languageCode = "ko";
const db = getFirestore(app);
if (__EMULATOR__) {
  if (location.hostname !== '127.0.0.1') throw new Error('테스트는 로컬 환경에서만 실행할 수 있어요.');
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8787);
}

const posts = collection(db, 'posts');
const profile = (id) => doc(db, 'profiles', id);
const saves = (user) => collection(profile(user.id), 'saves');
const idPattern = /^[A-Za-z0-9]{20}$/;
const iso = (time) => time.toDate().toISOString();
let member;

async function currentUser() {
  await auth.authStateReady();
  const id = auth.currentUser?.uid;
  if (!id || !auth.currentUser.emailVerified) return null;
  if (id === member?.id) return member;
  const user = await getDoc(profile(id));
  if (!user.exists()) return null;
  member = { id, name: user.data().name };
  return member;
}

async function authenticate(action, input) {
  if (action === 'logout') {
    await signOut(auth);
    member = null;
    return { user: null };
  }
  if (action === 'reset') {
    try {
      await sendPasswordResetEmail(auth, input.email.trim());
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }
    return { resetRequested: true };
  }
  if (action === 'emailSignup') {
    check(input.password.length >= 8, '비밀번호는 8자 이상 입력해 주세요.');
    check(input.password === input.confirm, '비밀번호가 일치하지 않아요.');
    const { user } = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
    try {
      await sendEmailVerification(user);
      return { needsVerification: true };
    } catch {
      return { needsVerification: true, sendFailed: true };
    }
  }
  if (action === 'resend' || action === 'verify') {
    const account = auth.currentUser;
    check(account, '이메일로 다시 로그인해 주세요.', 401);
    await account.reload();
    if (!account.emailVerified && action === 'resend') {
      await sendEmailVerification(account);
      return { needsVerification: true };
    }
    check(account.emailVerified, '메일의 인증 링크를 누른 뒤 다시 확인해 주세요.');
    await account.getIdToken(true);
  } else if (action === 'emailLogin') {
    await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
    if (!auth.currentUser.emailVerified) return { needsVerification: true };
  } else if (action === 'login') {
    if (__EMULATOR__) {
      // The Auth emulator accepts a JSON token for its mock Google provider.
      const token = JSON.stringify({ sub: input.email, email: input.email, email_verified: true });
      await signInWithCredential(auth, GoogleAuthProvider.credential(token));
    } else {
      await signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver);
    }
  }
  if (action !== 'signup') {
    const user = await currentUser();
    return { user, needsProfile: !user };
  }
  const id = auth.currentUser?.uid;
  check(id && auth.currentUser.emailVerified, '인증된 계정으로 다시 로그인해 주세요.', 401);
  const name = nickname(input.name);
  const claim = doc(db, 'names', name.toLowerCase());
  check(!(await getDoc(claim)).exists(), '다른 닉네임을 사용해 주세요.', 409);
  const batch = writeBatch(db);
  batch.set(claim, { uid: id });
  batch.set(profile(id), { name });
  await batch.commit();
  member = { id, name };
  return { user: member };
}

function pageQuery(source, size, cursor) {
  return query(source, ...(cursor ? [startAfter(cursor)] : []), limit(size));
}

async function* chunks(source, size = 50) {
  let cursor;
  for (;;) {
    const part = await getDocs(pageQuery(source, size, cursor));
    if (part.empty) return;
    yield part.docs;
    if (part.size < size) return;
    cursor = part.docs.at(-1);
  }
}

function readPost(snapshot, saved) {
  const data = snapshot.data();
  // Recheck imported content, especially links, before showing it in a browser.
  const fields = postFields(data);
  return {
    ...fields,
    tags: JSON.parse(fields.tags),
    author: data.author,
    id: snapshot.id,
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt),
    saved,
    commentCount: data.commentCount,
    viewCount: data.viewCount ?? 0,
  };
}

async function feed(user, params) {
  const { q, scope, type, page, sort } = feedFilters(params);
  check(scope === 'all' || user, '로그인이 필요해요.', 401);
  const bookmarks = params.has('bookmarks') ? new Set(params.get('bookmarks').split(',').filter(Boolean)) : null;
  if (bookmarks?.size === 0) return { posts: [], total: 0 };
  const saved = new Set();
  if (user) {
    for (const snapshot of (await getDocs(saves(user))).docs) saved.add(snapshot.id);
  }
  if (scope === 'saved' && !saved.size) return { posts: [], total: 0 };
  const order = sort === 'comments' ? [orderBy('lastCommentAt', 'desc')] : [];
  const active = query(posts, where('deleted', '==', false));
  const source = query(active, ...order, orderBy('createdAt', 'desc'));
  const indexed = chunks(source, sort === 'popular' || q || type || scope !== 'all' ? 50 : 16);
  const readActive = async (size, cursor) =>
    (await getDocsFromServer(pageQuery(active, size, cursor))).docs;
  const start = (page - 1) * 15;
  const results = [];
  let matched = 0;
  // Firestore has no native substring search. Only a search needs an exact result count.
  for await (const group of feedGroups(indexed, readActive, sort)) {
    for (const snapshot of group) {
      if (bookmarks && !bookmarks.has(snapshot.id)) continue;
      const p = snapshot.data();
      if (type && p.type !== type) continue;
      if (scope === 'mine' && p.author.id !== user.id) continue;
      if (scope === 'saved' && !saved.has(snapshot.id)) continue;
      if (
        q &&
        ![p.title, p.body, p.feedback, ...p.tags].some((t) => t.toLowerCase().includes(q.toLowerCase()))
      )
        continue;
      if (matched++ < start) continue;
      if (results.length < 15) results.push(readPost(snapshot, saved.has(snapshot.id)));
      else if (!q) return { posts: results, more: true };
    }
  }
  return { posts: results, total: matched };
}

async function detail(user, ref) {
  let snapshot;
  try {
    snapshot = await getDoc(ref);
  } catch (e) {
    if (e.code === 'permission-denied') throw new ApiError(404, '게시글을 찾을 수 없어요.');
    throw e;
  }
  check(snapshot.exists(), '게시글을 찾을 수 없어요.', 404);
  const saved = user && (await getDoc(doc(saves(user), ref.id))).exists();
  const post = readPost(snapshot, Boolean(saved));
  const comments = [];
  if (post.commentCount) {
    const source = query(collection(ref, 'comments'), orderBy('createdAt'));
    for await (const group of chunks(source)) {
      for (const comment of group) {
        const data = comment.data();
        comments.push({ ...data, id: comment.id, createdAt: iso(data.createdAt) });
      }
    }
  }
  return { post, comments };
}

async function write(user, ref, action, method, input) {
  check(user, '로그인이 필요해요.', 401);
  const now = serverTimestamp();
  if (action === 'save') {
    const target = doc(saves(user), ref.id);
    const saved = method === 'PUT';
    if (saved) {
      if (!(await getDoc(target)).exists()) await setDoc(target, { createdAt: now });
    } else await deleteDoc(target);
    return { saved };
  }
  if (action === 'comments') {
    const { body } = commentFields({ body: input.body });
    const parentId = input.parentId ?? null;
    check(parentId === null || idPattern.test(parentId), '답글을 남길 댓글을 확인해 주세요.');
    const target = doc(collection(ref, 'comments'));
    const batch = writeBatch(db);
    batch.set(target, { author: user, body, parentId, createdAt: now });
    batch.update(ref, { commentCount: increment(1), lastCommentAt: now, lastCommentId: target.id });
    await batch.commit();
    return { comment: { id: target.id } };
  }
  if (method === 'DELETE') {
    await updateDoc(ref, { deleted: true, updatedAt: now });
    return { ok: true };
  }
  const fields = postFields(input);
  const content = { ...fields, tags: JSON.parse(fields.tags), updatedAt: now };
  if (method === 'PATCH') await updateDoc(ref, content);
  else
    await setDoc(ref, {
      ...content,
      author: user,
      createdAt: now,
      deleted: false,
      commentCount: 0,
      lastCommentAt: null,
      lastCommentId: null,
    });
  return { post: { id: ref.id } };
}

export async function clientRequest(path, method, input) {
  try {
    if (['signup', 'login', 'logout', 'emailLogin', 'emailSignup', 'reset', 'verify', 'resend'].includes(path)) return await authenticate(path, input);
    const user = await currentUser();
    if (path === 'me') return { user };
    const url = new URL('/' + path, location.origin);
    const [, , id, action] = url.pathname.split('/');
    if (!id && method === 'GET') return await feed(user, url.searchParams);
    check(!id || idPattern.test(id), '올바른 글 주소가 아니에요.', 404);
    const ref = id ? doc(posts, id) : doc(posts);
    if (id && action === 'view' && method === 'POST') {
      await updateDoc(ref, { viewCount: increment(1) });
      return { viewCount: (await getDoc(ref)).data().viewCount };
    }
    if (method === 'GET') return await detail(user, ref);
    return await write(user, ref, action, method, input);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const messages = {
      'auth/email-already-in-use': '이미 가입된 이메일이에요. 로그인하거나 비밀번호를 재설정해 주세요.',
      'auth/invalid-email': '이메일 주소를 확인해 주세요.',
      'auth/weak-password': '더 안전한 비밀번호를 입력해 주세요.',
      'auth/password-does-not-meet-requirements': '비밀번호가 보안 기준을 충족하지 않아요.',
      'auth/invalid-credential': '이메일 또는 비밀번호를 확인해 주세요.',
      'auth/user-not-found': '이메일 또는 비밀번호를 확인해 주세요.',
      'auth/wrong-password': '이메일 또는 비밀번호를 확인해 주세요.',
      'auth/too-many-requests': '요청이 많아요. 잠시 후 다시 시도해 주세요.',
      'auth/popup-closed-by-user': 'Google 로그인을 취소했어요.',
      'auth/popup-blocked': '팝업을 허용하고 다시 로그인해 주세요.',
      'auth/unauthorized-domain': 'Firebase 승인 도메인 설정을 확인해 주세요.',
      'auth/operation-not-allowed': '현재 이 로그인 방법은 사용할 수 없어요.',
      'auth/configuration-not-found': 'Firebase Authentication과 로그인 방법 설정을 확인해 주세요.',
      'permission-denied': '요청 권한이 없어요. 로그인 상태와 작성자를 확인해 주세요.',
      'resource-exhausted': '사용량 한도를 초과했어요. 나중에 다시 시도해 주세요.',
      'failed-precondition': '데이터베이스 색인이 준비되지 않았어요.',
    };
    throw new Error(messages[err.code] || '서비스에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}
