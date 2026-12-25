"""로컬 Auth(9099)·Firestore(8787) 에뮬레이터 전용 화면 검사."""

import re
import secrets
import shutil
import subprocess
import tempfile
from contextlib import ExitStack, contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


@contextmanager
def static_site():
    root = Path(__file__).resolve().parents[2]
    with tempfile.TemporaryDirectory(prefix='moadeck-emulator-') as folder:
        target = Path(folder) / 'moadeck'
        subprocess.run(['node', 'community/pages/build.js', str(target), '--emulator'],
                       cwd=root, check=True, timeout=60)
        handler = partial(SimpleHTTPRequestHandler, directory=folder)
        with ThreadingHTTPServer(('127.0.0.1', 0), handler) as httpd:
            server = Thread(target=httpd.serve_forever, daemon=True)
            server.start()
            try:
                yield f'http://127.0.0.1:{httpd.server_port}/moadeck/'
            finally:
                httpd.shutdown()
                server.join()


def email_signup(page, base):
    page.goto(base + '#/guide')
    page.locator('#header [data-login]').click()
    page.locator('[data-email=emailSignup]').click()
    email = secrets.token_hex(8) + '@example.com'
    password = secrets.token_hex(12)
    form = page.locator('#auth')
    submit = form.locator('[type=submit]')
    form.locator('[name=email]').fill(email)
    form.locator('[name=password]').fill(password)
    form.locator('[name=confirm]').fill(password + 'x')
    submit.click()
    expect(form.locator('.error')).to_contain_text('일치')
    form.locator('[name=confirm]').fill(password)
    submit.click()
    expect(page.locator('[data-resend]')).to_be_visible()
    submit.click()
    expect(form.locator('.error')).to_contain_text('인증 링크')
    page.locator('[data-resend]').click()
    expect(form.locator('[role=status]')).to_contain_text('다시 보냈')
    page.locator('[data-close]').click()
    page.locator('#header [data-login]').click()
    page.locator('[data-email=emailLogin]').click()
    page.locator('[data-email=reset]').click()
    form.locator('[name=email]').fill(email)
    submit.click()
    expect(form.locator('[role=status]')).to_contain_text('재설정')
    form.locator('[name=email]').fill(email)
    form.locator('[name=password]').fill(password)
    submit.click()
    expect(page.locator('[data-resend]')).to_be_visible()

    auth = 'http://127.0.0.1:9099'
    codes = page.request.get(auth + '/emulator/v1/projects/demo-moadeck/oobCodes').json()['oobCodes']
    code = next(item['oobCode'] for item in reversed(codes)
                if item['email'] == email and item['requestType'] == 'VERIFY_EMAIL')
    response = page.request.post(auth + '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-moadeck',
                                 data={'oobCode': code})
    assert response.ok
    submit.click()
    name = '메일' + secrets.token_hex(5)
    form.locator('[name=name]').fill(name)
    submit.click()
    expect(page.locator('#header .profile strong')).to_have_text(name)


def register(page, base, name):
    page.goto(base)
    expect(page.locator('.feed')).to_be_visible()
    page.locator('#header [data-login]').click()
    form = page.locator('#auth')
    form.locator('[name=email]').fill(f'example-{secrets.token_hex(10)}@example.com')
    form.locator('[type=submit]').click()
    form.locator('[name=name]').fill(name)
    form.locator('[type=submit]').click()
    expect(form).not_to_be_visible()
    expect(page.locator('#main[aria-busy=true]')).to_have_count(0)
    expect(page.locator('#header [data-profile]')).to_be_visible()
    expect(page.locator('#header .profile strong')).to_have_text(name)


def comment(form, text):
    form.locator('[name=body]').fill(text)
    form.locator('[type=submit]').click()
    expect(form.page.get_by_text(text, exact=True)).to_be_visible()


def exercise(owner, reader, base):
    run = secrets.token_hex(4)
    maker = '예시제작자' + run
    tester = '예시독자' + run
    register(owner, base, maker)
    owner.locator('#header a[href="#/write"]').click()
    editor = owner.locator('#editor')
    editor.locator('label:has([name=type][value=test])').click()
    title = '예시 시간표 테스트 ' + run
    editor.locator('[name=title]').fill(title)
    editor.locator('[name=url]').fill('https://example.com/calendar')
    editor.locator('[name=body]').fill('예시 · 시간표에 수업을 추가해 주세요.')
    editor.locator('[name=feedback]').fill('예시 · 검색은 편했나요?')
    editor.locator('[type=submit]').click()
    expect(owner).to_have_url(re.compile(re.escape(base) + r'#/posts/[a-zA-Z0-9]{20}$'))
    detail = owner.url
    expect(owner.locator('.detail h1')).to_have_text(title)

    expect(owner.locator('[data-views]')).to_have_text('0')
    # 별도 브라우저에서 가입 전 공개 범위와 가입 후 작성자 권한을 구분한다.
    reader.goto(detail)
    expect(reader.locator('.detail h1')).to_have_text(title)
    expect(reader.locator('[data-views]')).to_have_text('1')
    reader.reload()
    expect(reader.locator('[data-views]')).to_have_text('1')
    reader.goto(base)
    reader.locator('.sort select').select_option('popular')
    expect(reader.locator('.sort select')).to_have_value('popular')
    expect(reader.locator('[data-views]').first).to_have_text('1')
    reader.goto(detail)
    expect(reader.locator('.detail h1')).to_have_text(title)
    guest_save = reader.locator('.detail button[data-save]')
    guest_save.click()
    expect(guest_save).to_have_attribute('aria-pressed', 'true')
    reader.locator('#mobile a[href="#/saved"]').click()
    expect(reader.locator('.open-post')).to_have_text(title)
    reader.locator('.excerpt').click()
    expect(reader.locator('form.comment-form')).to_be_visible()
    expect(reader.locator('dialog')).not_to_be_visible()
    register(reader, base, tester)
    reader.locator('.open-post').filter(has_text=title).click()
    expect(reader).to_have_url(detail)
    expect(reader.locator('.detail > article .byline')).to_contain_text(maker)
    expect(reader.locator('[data-delete], .detail-head a[href$="/edit"]')).to_have_count(0)
    save = reader.locator('button[data-save]')
    save.click()
    expect(save).to_have_attribute('aria-pressed', 'true')
    feedback = '예시 · 검색이 편해요.'
    comment(reader.locator('form.comment-form'), feedback)
    reader.goto(detail + '/edit')
    expect(reader.locator('.empty')).to_contain_text('작성자')
    expect(reader.locator('#editor')).to_have_count(0)

    owner.reload()
    expect(owner.locator('.comment .byline')).to_contain_text(tester)
    expect(owner.get_by_text(feedback, exact=True)).to_be_visible()
    expect(owner.locator('button[data-save]')).to_have_attribute('aria-pressed', 'false')
    owner.locator('[data-reply]').click()
    reply = '예시 · 의견 감사합니다.'
    comment(owner.locator('.comment form.comment-form'), reply)
    owner.locator('.detail-head a[href$="/edit"]').click()
    updated = title + ' 수정'
    editor.locator('[name=title]').fill(updated)
    editor.locator('[type=submit]').click()
    expect(owner).to_have_url(detail)
    expect(owner.locator('.detail h1')).to_have_text(updated)

    reader.goto(base + '#/saved')
    reader.reload()
    expect(reader.locator('.open-post')).to_have_text(updated)
    reader.locator('.open-post').click()
    expect(reader).to_have_url(detail)
    expect(save).to_have_attribute('aria-pressed', 'true')
    expect(reader.get_by_text(reply, exact=True)).to_be_visible()
    expect(reader.locator('.comment .comment .byline b')).to_have_text('제작자')
    if reader.evaluate('document.documentElement.scrollWidth > innerWidth'):
        raise AssertionError('모바일 화면이 가로로 넘쳐요.')


def main():
    expect.set_options(timeout=15000)
    errors = []
    with static_site() as base, sync_playwright() as api, ExitStack() as stack:
        def local_only(route):
            request = route.request
            url = urlsplit(request.url)
            if request.method == 'GET' and request.url.startswith(base):
                route.continue_()
            elif url.scheme == 'http' and url.hostname == '127.0.0.1' and url.port in (8787, 9099):
                route.continue_()
            else:
                errors.append(f'허용하지 않은 요청 {url.hostname}')
                route.abort()

        def block_socket(ws):
            errors.append('웹소켓 연결 시도')
            ws.close()

        def new_browser(width):
            browser = api.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
            stack.callback(browser.close)
            context = browser.new_context(service_workers='block', viewport={'width': width, 'height': 800})
            context.route('**/*', local_only)
            context.route_web_socket('**/*', block_socket)
            page = context.new_page()
            page.set_default_timeout(15000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            return page

        try:
            email_signup(new_browser(360), base)
            exercise(new_browser(1280), new_browser(360), base)
        finally:
            if errors:
                raise AssertionError(errors)
    print('Firebase 화면 검사 통과 · 프로필, 글쓰기, 권한, 저장함, 댓글, 제작자 답글, 수정, 새로고침')


if __name__ == '__main__':
    main()
