"""외부 전송 없이 실제 분석 SDK로 동의·철회와 이벤트 범위를 검사한다."""

import gzip
import hashlib
import json
import os
import shutil
import subprocess
import time
from collections import Counter
from urllib.parse import unquote, urlsplit
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from pages_setup import DOMAIN, PROJECT, ROOT, check_trial, static_site

POST_ID = 'CanaryPost0000000001'
NEW_ID = 'CanaryPost0000000002'
THREAD_ID = 'CanaryRoot0000000001'
SERVICE = 'https://example.com/CanaryService'
FIREBASE = """
export {pages, route, hrefFor} from './routes.js';
export const emulator = false, localTrial = false, googleLogin = true;
let user = null, member, nextUser, commentId = 0;
const createdAt = new Date().toISOString();
const author = {id: 'CanaryAuthorUid', name: '예시제작자'};
const example = {
  id: '%s', type: 'test', saved: false, title: '예시제목', body: '예시본문',
  feedback: '예시질문', url: '%s', tags: ['예시태그'], author,
  createdAt, updatedAt: createdAt, commentCount: 1,
};
const posts = [example];
const threads = {[example.id]: [{id: '%s', parentId: null, author, body: '예시원댓글', createdAt}]};

export async function clientRequest(path, method, input) {
  if (path === 'me') return {user};
  if (path === 'login') {
    if (!member) return {needsProfile: true};
    user = nextUser;
    return {user};
  }
  if (path === 'logout') {
    nextUser = user === member ? author : member;
    user = null;
    return {user};
  }
  if (path === 'signup') {
    member = user = {id: 'CanaryReaderUid', name: input.name};
    return {user};
  }
  if (path.startsWith('posts?')) return {posts, total:posts.length};
  if (path === 'posts' && method === 'POST') {
    const id = '%s';
    posts.unshift({...input, id, author:user, saved:false, createdAt, updatedAt:createdAt, commentCount:0});
    threads[id] = [];
    return {post:{id}};
  }
  const post = posts.find(item => path.split('/')[1] === item.id);
  const comments = threads[post.id];
  if (path === 'posts/' + post.id) {
    if (method === 'PATCH') Object.assign(post, input);
    if (method === 'DELETE') posts.splice(posts.indexOf(post), 1);
    return {post, comments};
  }
  if (path.endsWith('/save')) {
    post.saved = method === 'PUT';
    return {saved: post.saved};
  }
  if (path.endsWith('/comments')) {
    const id = 'CanaryNote000000000' + (++commentId);
    comments.push({id, author:user, parentId:null, ...input, createdAt});
    post.commentCount++;
    return {comment:{id}};
  }
  throw new Error('예시 요청 범위를 벗어났어요.');
}
""" % (POST_ID, SERVICE, THREAD_ID, NEW_ID)

EXPECTED = {
    'community_opened', 'feed_viewed', 'signup_completed', 'search_completed',
    'post_viewed', 'service_clicked', 'post_saved', 'post_unsaved', 'comment_published',
    'login_completed', 'editor_opened', 'post_published', 'post_edited', 'post_deleted', 'post_shared',
}
PROPERTIES = {
    'app', 'schema_version', 'signed_in', 'scope', 'sort', 'post_type', 'has_search', 'has_results',
    'editing', 'post_key', 'is_author', 'is_reply', 'parent_is_author', 'thread_key', 'surface', 'method',
}


def event_key(kind, document):
    return hashlib.sha256(f'moadeck:{kind}:{document}'.encode()).hexdigest()


def check_payloads(payloads, device_id):
    events = [event for batch in payloads for event in batch['events']]
    raw = unquote(json.dumps(payloads, ensure_ascii=False)).lower()
    if any(word in raw for word in ['canary', '예시', 'https://', 'http://', 'referrer', 'referer',
                                    'example.com', '127.0.0.1', 'utm_source', 'page_url']):
        raise AssertionError('이벤트에 주소, 식별자 또는 사용자 입력이 포함됐어요.')

    names = Counter(e['event_type'] for e in events)
    if names.keys() - EXPECTED:
        raise AssertionError('허용하지 않은 자동 수집 이벤트가 있어요.')
    if names['post_published'] != 1 or names['login_completed'] != 2 or names['signup_completed'] != 1:
        raise AssertionError('글 등록, 계정 전환 또는 가입 횟수를 확인하세요.')

    original, published = event_key('post', POST_ID), event_key('post', NEW_ID)
    post_types = {original: 'test', published: 'made'}
    views, comments = Counter(), Counter()
    for event in events:
        kind = event['event_type']
        props = event.get('event_properties', {})
        allowed_fields = {'event_type', 'event_properties', 'device_id', 'ip', 'time', 'insert_id'}
        if event.keys() - allowed_fields or event.get('ip') != '0.0.0.0':
            raise AssertionError('분석 요청에 허용하지 않은 필드가 있거나 IP가 가려지지 않았어요.')
        if not device_id or event.get('device_id') != device_id or props.keys() - PROPERTIES:
            raise AssertionError('동의 시점의 기기 ID 또는 속성 범위를 확인하세요.')
        if props.get('app') != 'moadeck' or props.get('schema_version') != 1:
            raise AssertionError(f'{kind} 앱 이름 또는 스키마 버전을 확인하세요.')
        post = props.get('post_key')
        if kind.startswith('post_') or kind in ('service_clicked', 'comment_published'):
            if post not in post_types or props.get('post_type') != post_types[post]:
                raise AssertionError(f'{kind} 글 유형 또는 익명화된 글 식별자를 확인하세요.')
        if kind == 'post_published' and (post != published or props.get('is_author') is not True):
            raise AssertionError('등록한 글의 식별자와 제작자 여부를 확인하세요.')
        if kind == 'post_viewed':
            views[post] += 1
        if kind == 'service_clicked' and props.get('surface') != 'detail':
            raise AssertionError('상세 화면의 서비스 이동 경로를 확인하세요.')
        if kind == 'search_completed' and not (props.get('has_search') and props.get('has_results')):
            raise AssertionError('검색 성공 여부가 잘못 기록됐어요.')
        if kind == 'comment_published':
            for key in ('is_reply', 'is_author', 'parent_is_author'):
                if not isinstance(props.get(key), bool):
                    raise AssertionError(f'댓글의 {key} 값이 올바르지 않아요.')
            comments[post, props['thread_key'], props['is_reply'], props['is_author'], props['parent_is_author']] += 1
    if any(names[name] != 1 for name in ('post_edited', 'post_deleted', 'post_shared')):
        raise AssertionError('글 수정, 삭제, 공유 이벤트가 중복됐어요.')
    if views != {original: 1, published: 4}:
        raise AssertionError('새 글 열기와 댓글로 인한 화면 갱신의 조회수 구분을 확인하세요.')
    # 새 글에 쓴 다른 회원의 피드백과 제작자 답글은 같은 글과 대화에 속한다.
    thread = event_key('thread', 'CanaryNote0000000003')
    if comments != {
        (original, event_key('thread', 'CanaryNote0000000001'), False, False, False): 1,
        (original, event_key('thread', THREAD_ID), True, False, True): 1,
        (published, thread, False, False, False): 1,
        (published, thread, True, True, False): 1,
    }:
        raise AssertionError('피드백과 제작자 답글의 연결 또는 작성자 구분을 확인하세요.')


def comment(form, body):
    form.locator('[name=body]').fill(body)
    form.locator('[type=submit]').click()
    expect(form.page.get_by_text(body, exact=True)).to_be_visible()


def switch_account(page, name):
    page.locator('[data-profile]').click()
    page.locator('[data-logout]').click()
    page.locator('#header [data-login]').click()
    page.locator('#auth [type=submit]').click()
    expect(page.locator('#header .profile strong')).to_have_text(name)
    page.get_by_role('link', name='예시공개글').click()
    expect(page.locator('.detail h1')).to_have_text('예시공개글')


def interact(page):
    page.locator('#header [data-login]').click()
    page.locator('#auth [type=submit]').click()
    page.locator('#auth [name=name]').fill('예시테스터')
    page.locator('#auth [type=submit]').click()
    expect(page.locator('#header [data-profile]')).to_be_visible()
    query = page.locator('#search [name=q]')
    query.fill('예시검색어')
    query.press('Enter')
    expect(page.locator('.query')).to_contain_text('예시검색어')
    page.locator('.open-post').click()
    expect(page.locator('.detail h1')).to_have_text('예시제목')
    save = page.locator('button[data-save]')
    for pressed in ('true', 'false'):
        save.click()
        expect(save).to_have_attribute('aria-pressed', pressed)
    comment(page.locator('form.comment-form'), '예시새댓글')
    page.locator(f'[data-reply="{THREAD_ID}"]').click()
    comment(page.locator('.comment form.comment-form'), '예시답글')
    with page.expect_popup() as popup:
        page.locator('.visit a.external').click()
    popup.value.close()

    page.locator('#header a[href="#/write"]').click()
    editor = page.locator('#editor')
    expect(editor.locator('[name=type][value=made]')).to_be_checked()
    editor.locator('[name=title]').fill('예시공개글')
    editor.locator('[name=body]').fill('예시서비스소개')
    editor.locator('[name=url]').fill(SERVICE)
    editor.locator('[type=submit]').click()
    expect(page.locator('.detail h1')).to_have_text('예시공개글')
    switch_account(page, '예시제작자')
    comment(page.locator('form.comment-form'), '예시타인피드백')
    switch_account(page, '예시테스터')
    page.locator('[data-reply]').click()
    comment(page.locator('.comment form.comment-form'), '예시작성자답글')
    expect(page.locator('.comment .comment .byline b')).to_have_text('제작자')
    page.locator('[data-share]').click()
    expect(page.locator('#toast')).to_contain_text('복사')
    page.locator('.detail-head').get_by_text('수정').click()
    editor.locator('[name=title]').fill('예시수정글')
    editor.locator('[type=submit]').click()
    expect(page.locator('.detail h1')).to_have_text('예시수정글')
    page.locator('[data-delete]').click()
    page.locator('[data-confirm]').click()
    expect(page.locator('#toast')).to_contain_text('삭제')


def wait_for_events(page, payloads, sessions=1):
    deadline = time.monotonic() + 8
    while True:
        events = [e for batch in payloads for e in batch['events']]
        names = Counter(e['event_type'] for e in events)
        missing = EXPECTED.difference(names)
        # 글 삭제 후 내 글로 이동할 때와 다른 탭을 열 때 마지막 목록 이벤트까지 기다린다.
        mine = any(e['event_type'] == 'feed_viewed' and e['event_properties']['scope'] == 'mine'
                   for e in events)
        if (mine and not missing and names['comment_published'] >= 4
                and names['community_opened'] >= sessions and names['feed_viewed'] >= 4 + sessions):
            return
        if time.monotonic() > deadline:
            raise AssertionError(f'이벤트 전송 시간 초과 · {sorted(missing)}, 댓글 {names["comment_published"]}건')
        page.wait_for_timeout(100)


def check_report(browser, payloads):
    # SDK에서 받은 예시 이벤트를 내보내기 형식으로 바꿔 집계까지 확인한다.
    report = subprocess.check_output(['node', 'community/analytics/report.mjs'], cwd=ROOT, text=True)
    events = [event for batch in payloads for event in batch['events']]
    lines = [json.dumps({**e, 'event_time': '2026-06-01 00:00:%02d' % i}).encode()
             for i, e in enumerate(events)]
    page = browser.new_page(viewport={'width': 390, 'height': 850})
    requests = []
    page.on('request', lambda _: requests.append('request'))
    page.set_content(report)
    files = page.locator('#files')
    files.set_input_files([
        {'name': 'example.json', 'mimeType': 'application/json', 'buffer': b'\n'.join(lines[::2])},
        {'name': 'example.json.gz', 'mimeType': 'application/gzip', 'buffer': gzip.compress(b'\n'.join(lines[1::2]))},
    ])
    page.locator('#cutoff').fill('2026-06-09T00:00')
    page.locator('button').click()
    expect(page.locator('#answered')).to_have_text('1개')
    expect(page.locator('#replies')).to_have_text('100.0%')
    expect(page.locator('#feedback')).to_have_text('100.0%')
    page.locator('#cutoff').fill('2026-06-02T00:00')
    page.locator('button').click()
    expect(page.locator('#status')).to_contain_text('관찰 중 1개')
    expect(page.locator('#answered')).to_have_text('—')
    if requests or page.evaluate('document.documentElement.scrollWidth > innerWidth'):
        raise AssertionError('집계 화면의 네트워크 요청과 모바일 폭을 확인하세요.')
    page.close()


def exercise(browser, base):
    context = browser.new_context(service_workers='block', permissions=['clipboard-write'])
    payloads, activity, errors = [], [], []
    endpoint = 'https://api2.amplitude.com/2/httpapi'
    auth = 'https://identitytoolkit.googleapis.com/v1/projects'
    query = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents:runQuery'
    cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST',
            'Access-Control-Allow-Headers': '*'}

    def intercept(route):
        req = route.request
        url = req.url.partition('?')[0]
        if req.method == 'GET' and req.url.startswith(base):
            if url == base + 'firebase.js':
                return route.fulfill(content_type='text/javascript', body=FIREBASE)
            if url == base + 'amplitude-sdk.js':
                activity.append('sdk')
            return route.continue_()
        if req.url == SERVICE and req.method == 'GET':
            return route.fulfill(content_type='text/html', body='<title>예시 서비스</title>')
        if url == endpoint:
            activity.append('upload')
        if req.method == 'OPTIONS' and url in (endpoint, auth, query):
            return route.fulfill(status=204, headers=cors)
        if req.method == 'GET' and url == auth:
            return route.fulfill(headers=cors, json={'authorizedDomains': [DOMAIN]})
        if req.method == 'POST' and url == query:
            return route.fulfill(headers=cors, json=[{'readTime': '2026-01-01T00:00:00Z'}])
        if req.method == 'POST' and req.url == endpoint:
            if req.headers.get('referer') or req.headers.get('cookie'):
                errors.append('분석 요청의 출처 정보 또는 쿠키를 확인하세요.')
            data = req.post_data_buffer
            if data.startswith(b'\x1f\x8b'):
                data = gzip.decompress(data)
            payload = json.loads(data)
            payloads.append(payload)
            return route.fulfill(headers=cors, json={
                'code': 200, 'events_ingested': len(payload['events']),
                'payload_size_bytes': len(data), 'server_upload_time': int(time.time() * 1000),
            })
        errors.append(f'허용하지 않은 요청 {req.method} {urlsplit(url).hostname}')
        return route.abort()

    def block_socket(ws):
        errors.append('웹소켓 연결 시도')
        ws.close()

    context.route('**/*', intercept)
    context.route_web_socket('**/*', block_socket)
    page = context.new_page()
    page.on('pageerror', lambda _: errors.append('스크립트 실행 오류'))
    page.set_default_timeout(7000)
    try:
        page.goto(base + '?utm_source=CanaryCampaign', referer='https://example.com/CanarySource')
        expect(page.locator('.open-post')).to_have_text('예시제목')
        accept = page.locator('[data-analytics-accept]')
        expect(accept).to_be_visible()
        if activity:
            raise AssertionError('동의 전에 SDK를 불러오거나 이벤트를 전송했어요.')
        page.locator('[data-analytics-decline]').click()
        page.reload()
        settings = page.locator('[data-analytics-settings]')
        expect(settings).to_contain_text('거절')
        settings.click()
        if activity:
            raise AssertionError('거절 상태에서 분석을 시작했어요.')
        accept.click()
        interact(page)
        wait_for_events(page, payloads)
        if activity.count('sdk') != 1:
            raise AssertionError('동의 후 SDK를 한 번만 불러와야 해요.')
        choice = page.evaluate("JSON.parse(localStorage.getItem('moadeck:analytics:v1'))")
        check_payloads(payloads, choice['id'])

        # 동의한 브라우저라도 체험판에는 분석을 적용하지 않는다.
        before = len(activity)
        trial = context.new_page()
        check_trial(trial, base + '?trial=1')
        trial.close()
        if len(activity) != before:
            raise AssertionError('체험판에서 분석을 시작했어요.')

        # 다른 탭에서 동의가 유지되는지, 철회가 양쪽에 적용되는지 확인한다.
        other = context.new_page()
        other.goto(base)
        other_settings = other.locator('[data-analytics-settings]')
        expect(other_settings).to_contain_text('허용')
        wait_for_events(page, payloads, sessions=2)
        check_payloads(payloads, choice['id'])
        before = len(activity)
        settings.click()
        page.locator('[data-analytics-decline]').click()
        expect(other_settings).to_contain_text('거절')
        if page.evaluate("localStorage.getItem('moadeck:analytics:v1')") != 'off':
            raise AssertionError('동의 철회 후 브라우저 ID가 남아 있어요.')
        for tab in [page, other]:
            tab.locator('#header .logo').click()
            tab.get_by_role('link', name='예시제목').click()
            expect(tab.locator('.detail h1')).to_have_text('예시제목')
        page.wait_for_timeout(5250)
        page.reload()
        expect(page.locator('.detail h1')).to_have_text('예시제목')
        if len(activity) != before:
            raise AssertionError('동의 철회 후 분석을 시작하거나 이벤트를 전송했어요.')
        check_report(browser, payloads)
    finally:
        context.close()
        if errors:
            raise AssertionError(errors)


def main():
    with patch.dict(os.environ, AMPLITUDE_API_KEY='a' * 32), static_site() as base, sync_playwright() as api:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        browser = api.chromium.launch(executable_path=chrome)
        try:
            exercise(browser, base)
        finally:
            browser.close()
    print('분석 검사 통과 · 동의, 가입, 검색, 조회, 서비스 이동, 저장, 글 등록, 계정 전환, 제작자 답글, 정보 최소화, 탭 간 철회, 체험판, 공유, 수정, 삭제, 지표 집계')


if __name__ == '__main__':
    main()
