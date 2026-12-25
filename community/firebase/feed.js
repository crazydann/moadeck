import { ApiError } from '../server/validation.js';

function newestFirst(a, b) {
  if (!a) return b ? 1 : 0;
  if (!b) return -1;
  return b.seconds - a.seconds || b.nanoseconds - a.nanoseconds;
}

// Match Firestore's descending timestamp and document ID order before filtering or paging.
function comparePosts(a, b, sort) {
  const left = a.data();
  const right = b.data();
  const byComment = sort === 'comments' ? newestFirst(left.lastCommentAt, right.lastCommentAt) : 0;
  const byTime = byComment || newestFirst(left.createdAt, right.createdAt);
  if (byTime || a.id === b.id) return byTime;
  return a.id > b.id ? -1 : 1;
}

export async function* feedGroups(indexedGroups, readActive, sort) {
  // Legacy posts have no viewCount. Firestore orderBy would silently omit them.
  if (sort === 'popular') {
    const docs = [];
    for await (const group of feedGroups(indexedGroups, readActive, 'latest')) docs.push(...group);
    docs.sort((a, b) => (b.data().viewCount ?? 0) - (a.data().viewCount ?? 0));
    yield docs;
    return;
  }
  let started = false;
  try {
    for await (const group of indexedGroups) {
      started = true;
      yield group;
    }
    return;
  } catch (error) {
    if (
      started ||
      error?.code !== 'failed-precondition' ||
      !/\bquery requires (?:an|a composite) index\b/i.test(error.message)
    ) {
      throw error;
    }
  }

  // Rules cap each query at 50. Never present an ID-ordered subset as the newest posts.
  const docs = await readActive(50);
  if (docs.length === 50 && (await readActive(1, docs.at(-1))).length) {
    throw new ApiError(503, '공개 글이 50개를 넘어 Firestore 복합 색인이 필요해요.');
  }
  yield docs.slice().sort((a, b) => comparePosts(a, b, sort));
}
