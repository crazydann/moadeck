const day = 86400000;
const kstDay = ms => Math.floor((ms + 9 * 3600000) / day);

export function summarize(posts, now) {
  const periods = [1, 7, 30, Infinity].map(days => ({
    label: days === 1 ? '오늘' : days === Infinity ? '전체' : `최근 ${days}일`,
    days, posts: 0, comments: 0, replies: 0,
  }));
  const types = ['made', 'test', 'need', 'free', 'all'].map(type => ({
    type, posts: 0, views: 0, comments: 0, replies: 0,
  }));
  let discussed = 0, answered = 0, viewed = 0;
  function count(time, field) {
    const age = kstDay(now) - kstDay(Date.parse(time));
    if (!Number.isFinite(age)) throw new Error('Invalid date');
    for (const period of periods) if (age >= 0 && age < period.days) period[field]++;
  }
  for (const post of posts) {
    const group = types.find(row => row.type === post.type);
    const total = types.at(-1);
    if (!group || group === total) throw new Error('Invalid post type');
    count(post.time, 'posts');
    if (post.views > 0) viewed++;
    if (post.comments.length) discussed++;
    if (post.comments.some(c => c.reply)) answered++;
    for (const row of [group, total]) {
      row.posts++;
      row.views += post.views;
    }
    for (const comment of post.comments) {
      const field = comment.reply ? 'replies' : 'comments';
      count(comment.time, field);
      group[field]++;
      total[field]++;
    }
  }
  return { periods, types, discussed, answered, viewed };
}
