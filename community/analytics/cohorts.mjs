const hour = 3_600_000;
const week = 168 * hour;
const validKey = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);

function timestamp(value) {
  // Amplitude 내보내기의 시간대 없는 시각은 UTC다. 잘못된 날짜의 자동 보정을 막는다.
  if (typeof value !== 'string') return NaN;
  const match =
    /^(\d{4}-\d{2}-\d{2})[ T]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)(Z|[+-]\d{2}:\d{2})?$/.exec(
      value,
    );
  if (!match) return NaN;
  const [, date, time, zone = 'Z'] = match;
  const day = new Date(date);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(date + 'T' + time + zone);
}

function mondayKst(time) {
  const date = new Date(time + 9 * hour);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function empty() {
  return { published: 0, pending: 0, with_maker_reply: 0, delays: [] };
}

function summary({ published, pending, with_maker_reply, delays }) {
  const eligible = published - pending;
  const n = delays.length;
  delays.sort((a, b) => a - b);
  const median = n ? (delays[Math.floor((n - 1) / 2)] + delays[Math.floor(n / 2)]) / 2 : null;
  return {
    published,
    pending,
    eligible,
    with_feedback: n,
    with_maker_reply,
    feedback_coverage: eligible ? n / eligible : null,
    maker_reply_coverage: n ? with_maker_reply / n : null,
    median_first_feedback_hours: median,
  };
}

function measure(post, cutoff, groups) {
  const end = post.start + week;
  for (const group of groups) group.published++;
  if (end > cutoff) {
    for (const group of groups) group.pending++;
    return;
  }

  // 입력 순서와 중복에 관계없이 같은 글, 같은 스레드의 최초 의견과 마지막 답글을 비교한다.
  const roots = new Map();
  const replies = new Map();
  for (const { time, thread, reply } of post.comments) {
    if (time < post.start || time >= end) continue;
    if (reply) replies.set(thread, Math.max(time, replies.get(thread) ?? -Infinity));
    else roots.set(thread, Math.min(time, roots.get(thread) ?? Infinity));
  }
  if (!roots.size) return;
  let first = Infinity;
  let answered = false;
  for (const [thread, time] of roots) {
    first = Math.min(first, time);
    if (replies.get(thread) >= time) answered = true;
  }
  for (const group of groups) {
    group.delays.push((first - post.start) / hour);
    if (answered) group.with_maker_reply++;
  }
}

export async function calculateMetrics(events, asOf) {
  const cutoff = timestamp(asOf);
  if (!Number.isFinite(cutoff)) throw new Error('기준 시각을 ISO 형식으로 지정하세요.');
  const posts = new Map();
  for await (const event of events) {
    const p = event?.event_properties;
    if (p?.app !== 'moadeck' || p.schema_version !== 1 || !validKey(p.post_key)) continue;
    const time = timestamp(event.event_time);
    if (!Number.isFinite(time) || time > cutoff) continue;
    const id = p.post_key.toLowerCase();
    const post = posts.get(id) ?? { start: Infinity, comments: [] };
    if (event.event_type === 'post_published') {
      if (!['made', 'test', 'need', 'free'].includes(p.post_type) || time >= post.start) continue;
      post.start = time;
      post.type = p.post_type;
    } else if (event.event_type === 'comment_published' && validKey(p.thread_key)) {
      if (p.parent_is_author !== false) continue;
      const root = p.is_author === false && p.is_reply === false;
      const reply = p.is_author === true && p.is_reply === true;
      if (!root && !reply) continue;
      post.comments.push({ time, thread: p.thread_key.toLowerCase(), reply });
    } else continue;
    posts.set(id, post);
  }

  const totals = empty();
  const cohorts = new Map();
  for (const post of posts.values()) {
    if (post.type !== 'made' && post.type !== 'test') continue;
    const monday = mondayKst(post.start);
    if (!cohorts.has(monday)) cohorts.set(monday, empty());
    measure(post, cutoff, [totals, cohorts.get(monday)]);
  }
  return {
    as_of: new Date(cutoff).toISOString(),
    totals: summary(totals),
    cohorts: [...cohorts.keys()].sort().map((week_kst) => ({
      week_kst,
      ...summary(cohorts.get(week_kst)),
    })),
  };
}
