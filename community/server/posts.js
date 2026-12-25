import { check, commentFields, feedFilters, postFields } from './validation.js';

const perPage = 15;

const postQuery = `
  SELECT coalesce((SELECT views FROM post_views WHERE post_id=p.id), 0) AS viewCount,
         p.id, p.type, p.title, p.body, p.url, p.feedback, p.tags,
         p.created_at AS createdAt, p.updated_at AS updatedAt,
         u.id AS authorId, u.name AS authorName,
         (SELECT count(*) FROM comments WHERE post_id=p.id) AS commentCount,
         EXISTS(SELECT 1 FROM saves WHERE user_id=? AND post_id=p.id) AS saved
  FROM posts p JOIN users u ON u.id=p.author_id
`;

function withAuthor({ authorId, authorName, ...record }) {
  return { ...record, author: { id: authorId, name: authorName } };
}

function formatPost(row) {
  return { ...withAuthor(row), tags: JSON.parse(row.tags), saved: Boolean(row.saved) };
}

function lookup(db, id, user) {
  const row = db.prepare(postQuery + ' WHERE p.id=? AND p.deleted_at IS NULL').get(user?.id ?? null, id);
  check(row, '게시글을 찾을 수 없어요.', 404);
  return formatPost(row);
}

export function feed(db, params, user) {
  const { type, scope, sort, page, q } = feedFilters(params);
  const filters = ['p.deleted_at IS NULL'];
  const args = [];
  if (params.has('bookmarks')) {
    const ids = params.get('bookmarks').split(',').filter(id => /^[1-9]\d*$/.test(id));
    filters.push('p.id IN (SELECT value FROM json_each(?))');
    args.push(JSON.stringify(ids.map(Number)));
  }
  if (scope !== 'all') {
    check(user, '로그인이 필요합니다.', 401);
    filters.push(
      scope === 'mine'
        ? 'p.author_id=?'
        : 'EXISTS(SELECT 1 FROM saves WHERE user_id=? AND post_id=p.id)',
    );
    args.push(user.id);
  }
  if (type) {
    filters.push('p.type=?');
    args.push(type);
  }
  if (q) {
    // Use SQLite's case folding on both sides to preserve exact non-ASCII matches.
    filters.push(`(instr(lower(p.title),lower(?)) OR instr(lower(p.body),lower(?))
      OR instr(lower(p.feedback),lower(?))
      OR EXISTS(SELECT 1 FROM json_each(p.tags) WHERE instr(lower(value),lower(?))))`);
    args.push(q, q, q, q);
  }

  const where = ' WHERE ' + filters.join(' AND ');
  const order =
    sort === 'comments'
      ? '(SELECT max(id) FROM comments WHERE post_id=p.id) DESC, p.id DESC'
      : sort === 'popular' ? 'viewCount DESC, p.id DESC' : 'p.id DESC';
  const { total } = db.prepare('SELECT count(*) AS total FROM posts p' + where).get(...args);
  const posts = db
    .prepare(postQuery + where + ` ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(user?.id ?? null, ...args, perPage, (page - 1) * perPage)
    .map(formatPost);
  return { posts, total };
}

export function createPost(db, user, input) {
  const { type, title, body, url, feedback, tags } = postFields(input);
  const now = new Date().toISOString();
  const { id } = db
    .prepare(
      `
    INSERT INTO posts(author_id,type,title,body,url,feedback,tags,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?) RETURNING id
  `,
    )
    .get(user.id, type, title, body, url, feedback, tags, now, now);
  return { post: lookup(db, id, user) };
}

const commentQuery = `
  SELECT c.id, c.body, c.parent_id AS parentId, c.created_at AS createdAt,
         u.id AS authorId, u.name AS authorName
  FROM comments c JOIN users u ON u.id=c.author_id
`;

function addComment(db, user, postId, input) {
  const { body, parentId } = commentFields(input);
  if (parentId !== null) {
    const parent = db
      .prepare('SELECT id FROM comments WHERE id=? AND post_id=? AND parent_id IS NULL')
      .get(parentId, postId);
    check(parent, '이 게시글에 있는 첫 단계 댓글에만 답글을 쓸 수 있어요.');
  }
  const { id } = db
    .prepare(
      `
    INSERT INTO comments(post_id,author_id,parent_id,body,created_at) VALUES(?,?,?,?,?) RETURNING id
  `,
    )
    .get(postId, user.id, parentId, body, new Date().toISOString());
  return { comment: withAuthor(db.prepare(commentQuery + ' WHERE c.id=?').get(id)) };
}

export function postAction(db, user, id, action, input) {
  const post = lookup(db, id, user);
  switch (action) {
    case 'GET': {
      const comments = db.prepare(commentQuery + ' WHERE c.post_id=? ORDER BY c.id').all(id);
      return { post, comments: comments.map(withAuthor) };
    }
    case 'POST/view': {
      if (user?.id === post.author.id) return { viewCount: post.viewCount };
      return db.prepare(`INSERT INTO post_views(post_id,views) VALUES(?,1)
        ON CONFLICT(post_id) DO UPDATE SET views=views+1 RETURNING views AS viewCount`).get(id);
    }
    case 'POST/comments':
      return addComment(db, user, id, input);
    case 'PUT/save':
      db.prepare('INSERT OR IGNORE INTO saves(user_id,post_id) VALUES(?,?)').run(user.id, id);
      return { saved: true };
    case 'DELETE/save':
      db.prepare('DELETE FROM saves WHERE user_id=? AND post_id=?').run(user.id, id);
      return { saved: false };
    case 'PATCH': {
      check(post.author.id === user.id, '작성자만 수정할 수 있어요.', 403);
      const { type, title, body, url, feedback, tags } = postFields(input);
      db.prepare(
        'UPDATE posts SET type=?, title=?, body=?, url=?, feedback=?, tags=?, updated_at=? WHERE id=?',
      ).run(type, title, body, url, feedback, tags, new Date().toISOString(), id);
      return { post: lookup(db, id, user) };
    }
    case 'DELETE':
      check(post.author.id === user.id, '작성자만 삭제할 수 있어요.', 403);
      db.prepare('UPDATE posts SET deleted_at=? WHERE id=?').run(new Date().toISOString(), id);
      return { ok: true };
  }
  check(false, '지원하지 않는 요청입니다.', 405);
}
