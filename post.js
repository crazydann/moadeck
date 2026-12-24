import { localTrial } from './mode.js';
import { avatar, esc, icon, time, types } from './common.js';
import { byline, postLinks, sidebar } from './feed.js';

export function editor(type, post = {}, back = '/') {
  return `<div class="editor-wrap">
    <a class="back" href="${esc(back)}">${icon('back', 17)} 돌아가기</a>
    <form id="editor" class="card" data-id="${post.id || ''}">
      <h1>${post.id ? '글 수정' : '글쓰기'}</h1>
      <fieldset><legend>글 유형</legend>
        <div class="choices">${Object.entries(types)
          .map(
            ([k, v]) => `<label>
          <input type="radio" name="type" value="${k}" ${type === k ? 'checked' : ''}>
          <span class="symbol ${k}">${icon(k)}</span>${v.name}${icon('check', 16)}
        </label>`,
          )
          .join('')}</div>
      </fieldset>
      <label>제목<input name="title" required minlength="2" maxlength="100" value="${esc(post.title || '')}"></label>
      <label><span id="url-label"></span><input name="url" inputmode="url" type="url" maxlength="2048"
        placeholder="https://example.com" value="${esc(post.url || '')}"></label>
      <label><span id="body-label"></span><textarea name="body" rows="6" required minlength="2" maxlength="5000">${esc(post.body || '')}</textarea></label>
      <label><span id="ask-label"></span><textarea name="feedback" rows="2" maxlength="300">${esc(post.feedback || '')}</textarea></label>
      <label>태그 <small>선택</small><input name="tags" maxlength="100" value="${esc(post.tags?.join(', ') || '')}"
        placeholder="쉼표로 구분해 최대 4개까지 입력해 주세요"></label>
      <p class="muted">${localTrial ? '체험판에서는 이 브라우저에만 저장돼요.' : '글은 누구나 볼 수 있어요.'} 개인정보나 인증 키가 포함된 링크는 올리지 마세요.</p>
      <p class="error" role="alert"></p>
      <div class="buttons"><a class="btn outline" href="${esc(back)}">취소</a>
        <button class="btn primary" type="submit">${post.id ? '수정 완료' : '등록하기'}</button></div>
    </form></div>`;
}

export function updateEditor(form) {
  const { type, title, url, body, feedback } = form.elements;
  const config = types[type.value];
  const optional = ' <small>선택</small>';
  title.placeholder = config.title;
  url.required = ['made', 'test'].includes(type.value);
  form.querySelector('#url-label').innerHTML = url.required ? '서비스 주소' : '관련 링크' + optional;
  form.querySelector('#body-label').textContent = config.label;
  body.placeholder = config.body;
  feedback.required = type.value === 'test';
  form.querySelector('#ask-label').innerHTML = config.ask + (feedback.required ? '' : optional);
  feedback.placeholder = '예시 · ' + config.example;
}

export function commentForm(id, parentId = '') {
  const label = parentId ? '답글' : '댓글';
  return `<form class="comment-form" data-id="${id}" data-parent="${parentId}">
    <textarea rows="2" aria-label="${label}" name="body" required maxlength="1000"
      placeholder="${parentId ? '답글을 남겨 주세요.' : '어떤 점이 좋았나요? 궁금한 점이나 개선 의견을 남겨 주세요.'}"></textarea>
    <p class="error" role="alert"></p>
    <div class="buttons">${parentId ? '<button type="button" data-cancel>취소</button>' : ''}
      <button type="submit" class="btn primary">${label} 등록</button></div>
  </form>`;
}

function thread(post, comments) {
  const children = new Map();
  for (const comment of comments) {
    if (!children.has(comment.parentId)) children.set(comment.parentId, []);
    children.get(comment.parentId).push(comment);
  }
  const author = ['test', 'made'].includes(post.type) ? '제작자' : '작성자';
  function item(c) {
    return `<article class="comment" id="comment-${c.id}">
      <div class="byline">${avatar(c.author)}${esc(c.author.name)}
        ${c.author.id === post.author.id ? `<b>${author}</b>` : ''} · ${time(c.createdAt)}</div>
      <p>${esc(c.body)}</p>
      ${
        c.parentId
          ? ''
          : `<button data-reply="${c.id}">${icon('reply', 15)} 답글</button>
        ${(children.get(c.id) || []).map(item).join('')}`
      }
    </article>`;
  }
  return (children.get(null) || []).map(item).join('');
}

export function detail({ post, comments }, user, back) {
  const mine = user?.id === post.author.id;
  return `<div class="layout">
    <div class="card detail">
      <article>
        <div class="detail-head"><a href="${esc(back)}" class="back">${icon('back', 17)} 목록으로</a>
          ${mine ? `<a href="/posts/${post.id}/edit">수정</a><button data-delete="${post.id}">삭제</button>` : ''}</div>
        ${byline(post)}<h1>${esc(post.title)}</h1>
        <p class="body">${esc(post.body)}</p>
        ${postLinks(post, true)}
      </article>
      <section id="comments"><h2>댓글 <em>${comments.length}</em></h2>
        ${user ? commentForm(post.id) : '<button data-login class="login-comment">로그인하고 댓글을 남겨 보세요.</button>'}
        ${comments.length ? thread(post, comments) : '<p class="muted first">첫 댓글을 남겨 주세요.</p>'}
      </section>
    </div>
    ${sidebar()}
  </div>`;
}
