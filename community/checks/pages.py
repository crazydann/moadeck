"""python community/checks/pages.py — GitHub Pages용 빌드를 로컬 하위 경로에서 검사한다."""

import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright


@contextmanager
def static_site():
    with tempfile.TemporaryDirectory(prefix='moadeck-pages-') as folder:
        root = Path(__file__).resolve().parents[2]
        subprocess.run(['node', 'community/pages/build.js', str(Path(folder) / 'moadeck')],
                       cwd=root, check=True, timeout=30)
        handler = partial(SimpleHTTPRequestHandler, directory=folder)
        with ThreadingHTTPServer(('127.0.0.1', 0), handler) as httpd:
            server = Thread(target=httpd.serve_forever, daemon=True)
            server.start()
            try:
                yield f'http://127.0.0.1:{httpd.server_port}/moadeck/'
            finally:
                httpd.shutdown()
                server.join()


def empty_home(page, base):
    page.goto(base)
    expect(page.locator('.feed .empty')).to_be_visible()
    expect(page.locator('.open-post')).to_have_count(0)
    expect(page.locator('#header [data-login]')).to_have_count(0)
    if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
        raise AssertionError('첫 화면이 가로로 넘쳐요.')


def exercise(page, base):
    empty_home(page, base)
    page.locator('#header a[href="#/write"]').click()
    form = page.locator('#editor')
    expect(form).to_be_visible()
    page.goto(base + '#/write?type=test')
    expect(form.locator('[name=type][value=test]')).to_be_checked()
    title = '예시 · 시간표 테스트'
    form.locator('[name=title]').fill(title)
    form.locator('[name=body]').fill('예시 · 과목을 찾아 시간표에 추가해 주세요.')
    form.locator('[name=url]').fill('https://example.com/calendar')
    form.locator('[name=feedback]').fill('예시 · 검색은 편했나요?')
    form.locator('button[type=submit]').click()
    detail = base + '#/posts/1'
    expect(page).to_have_url(detail)
    expect(page.locator('.detail h1')).to_have_text(title)
    save = page.locator('button[data-save]')
    save.click()
    expect(save).to_have_attribute('aria-pressed', 'true')
    comment = page.locator('form.comment-form')
    text = '예시 · 검색창을 바로 찾았어요.'
    comment.locator('[name=body]').fill(text)
    comment.locator('button[type=submit]').click()
    expect(page.get_by_text(text, exact=True)).to_be_visible()

    page.reload()
    expect(page.get_by_text(text, exact=True)).to_be_visible()
    expect(save).to_have_attribute('aria-pressed', 'true')
    page.set_viewport_size({'width': 360, 'height': 800})
    page.locator('#mobile a[href="#/saved"]').click()
    post = page.locator('.open-post')
    expect(post).to_have_text(title)
    expect(page.locator('.card-link')).to_have_attribute('href', '#/posts/1')
    post.click()
    expect(page).to_have_url(detail)
    expect(page.get_by_text(text, exact=True)).to_be_visible()
    if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
        raise AssertionError('모바일 상세 화면이 가로로 넘쳐요.')


def main():
    with static_site() as base, sync_playwright() as api:
        errors = []
        browser = api.chromium.launch(executable_path=shutil.which('chromium'))

        def local_only(route):
            request = route.request
            path = unquote(urlsplit(request.url).path)
            if request.method != 'GET' or not request.url.startswith(base) or '/api/' in path:
                errors.append(f'금지된 요청 {request.method} {path}')
                route.abort()
            else:
                route.continue_()

        def block_socket(ws):
            errors.append('웹소켓 연결을 시도했어요.')
            ws.close()

        def new_page(width):
            context = browser.new_context(service_workers='block', viewport={'width': width, 'height': 800})
            context.route('**/*', local_only)
            context.route_web_socket('**/*', block_socket)
            page = context.new_page()
            page.set_default_timeout(6000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('response', lambda response: errors.append(response.url) if response.status >= 400 else None)
            return page

        try:
            exercise(new_page(1280), base)
            # 같은 정적 주소도 별도 브라우저 저장소에서는 새 피드여야 한다.
            empty_home(new_page(360), base)
        finally:
            browser.close()
            if errors:
                raise AssertionError(errors)
    print('정적 화면 검사 통과 · 하위 경로, 글쓰기, 댓글, 저장, 새로고침, 모바일, 브라우저별 격리')


if __name__ == '__main__':
    main()
