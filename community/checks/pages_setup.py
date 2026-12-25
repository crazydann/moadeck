"""python community/checks/pages_setup.py — 외부 호출 없이 Firebase 설정 안내와 체험판을 검사한다."""

import json
import os
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PROJECT = 'moadeck-82064'
DOMAIN = 'crazydann.github.io'
DUMMY = 'AIza' + 'x' * 35


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def static_site(sdk=False):
    with tempfile.TemporaryDirectory(prefix='moadeck-setup-') as folder:
        config = Path(folder, 'test.json')
        marker = 'example-never-export-this-value'
        config.write_text(json.dumps({
            'projectId': PROJECT, 'appId': '1:123:web:abc', 'apiKey': DUMMY,
            'authDomain': PROJECT + '.firebaseapp.com', 'private_key': marker,
        }))
        www = Path(folder, 'www')
        www.mkdir()
        site = www / 'moadeck'
        subprocess.run(['node', 'community/pages/build.js', site, config],
                       cwd=ROOT, check=True, timeout=60, env={**os.environ, 'MOA_BROWSER_KEY': 'a' * 32 if sdk else ''})
        assert not (site / 'analytics.js').exists()
        assert not (site / 'amplitude-sdk.js').exists()
        assert ('amplitude' in (site / 'index.html').read_text().lower()) == sdk
        for path in site.rglob('*'):
            if path.is_file() and marker.encode() in path.read_bytes():
                raise AssertionError('공개할 수 없는 설정이 빌드에 포함됐어요.')

        handler = partial(StaticHandler, directory=www)
        with ThreadingHTTPServer(('127.0.0.1', 0), handler) as httpd:
            server = Thread(target=httpd.serve_forever, daemon=True)
            server.start()
            try:
                yield f'http://127.0.0.1:{httpd.server_port}/moadeck/'
            finally:
                httpd.shutdown()
                server.join()


def check_trial(page, address):
    page.goto(address)
    expect(page.locator('.trial-note')).to_be_visible()
    expect(page.locator('.feed .empty')).to_be_visible()
    expect(page.locator('#header [data-login]')).to_have_count(0)


def exercise(browser, base):
    ready = False
    requests = []
    errors = []
    context = browser.new_context(service_workers='block', viewport={'width': 360, 'height': 800},
                                  permissions=['clipboard-read', 'clipboard-write'])

    def local_only(route):
        request = route.request
        if request.method == 'GET' and request.url.startswith(base):
            return route.continue_()

        url = urlsplit(request.url)
        auth = (url.netloc == 'identitytoolkit.googleapis.com' and url.path == '/v1/projects')
        db = (url.netloc == 'firestore.googleapis.com'
              and url.path == f'/v1/projects/{PROJECT}/databases/(default)/documents:runQuery')
        headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST',
                   'Access-Control-Allow-Headers': 'Content-Type'}
        if url.scheme == 'https' and (auth or db) and parse_qs(url.query).get('key') == [DUMMY]:
            if request.method == 'OPTIONS':
                return route.fulfill(status=204, headers=headers)
            if auth and request.method == 'GET':
                requests.append('auth')
                data = {'authorizedDomains': [DOMAIN]} if ready else {'error': {'message': 'CONFIGURATION_NOT_FOUND'}}
                return route.fulfill(status=200 if ready else 400, headers=headers, json=data)
            if db and request.method == 'POST':
                requests.append('db')
                data = [{'readTime': '2026-01-01T00:00:00Z'}] if ready else {'error': {'status': 'PERMISSION_DENIED'}}
                return route.fulfill(status=200 if ready else 403, headers=headers, json=data)
        errors.append(f'허용하지 않은 요청 {request.method} {url.hostname}')
        route.abort()

    def block_socket(ws):
        errors.append('웹소켓 연결 시도')
        ws.close()

    context.route('**/*', local_only)
    context.route_web_socket('**/*', block_socket)
    page = context.new_page()
    page.on('pageerror', lambda _: errors.append('스크립트 실행 오류'))
    try:
        check_trial(page, base)
        page.goto(base + 'setup.html')
        for name, code in [('auth', 'missing'), ('domain', 'unknown'), ('db', 'denied')]:
            expect(page.locator(f'#{name}-state')).to_have_attribute('data-code', code)

        rules = (ROOT / 'community/firebase/firestore.rules').read_text().strip()
        expect(page.locator('#rules')).to_have_text(rules)
        for button, value in [('copy-domain', DOMAIN), ('copy-rules', rules)]:
            page.locator('#' + button).click()
            page.wait_for_function('async text => (await navigator.clipboard.readText()).trim() === text',
                                   arg=value, timeout=5000)
        page.locator('details:has(#rules) summary').click()
        expect(page.locator('#rules')).to_be_visible()
        if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
            raise AssertionError('360px 설정 화면이 가로로 넘쳐요.')

        ready = True
        requests.clear()
        page.locator('#retry').click()
        for name in ['auth', 'domain', 'db', 'index']:
            expect(page.locator(f'#{name}-state')).to_have_attribute('data-code', 'ok')
        if set(requests) != {'auth', 'db'}:
            raise AssertionError('다시 확인할 때 인증과 DB 상태를 모두 조회해야 해요.')

        # With working probes, load the real Firebase SDK without signing in or writing.
        page.evaluate("localStorage.setItem('moadeck:analytics:v1', JSON.stringify({id:crypto.randomUUID(), until:Date.now()+86400000}))")
        page.goto(base + '#/guide')
        expect(page.locator('.guide h1')).to_have_text('모아덱 이용 가이드')
        expect(page.locator('.trial-note')).to_have_count(0)
        expect(page.locator('.analytics-choice, .analytics-settings')).to_have_count(0)
        assert page.evaluate("localStorage.getItem('moadeck:analytics:v1')") is None
        page.locator('#header [data-login]').click()
        expect(page.locator('#auth button[type=submit]')).to_have_text('Google로 계속하기')

        page.goto(base + 'stats.html')
        expect(page.locator('#report')).to_be_visible()
        expect(page.locator('#periods tr')).to_have_count(4)
        expect(page.locator('#types tr')).to_have_count(5)
        requests.clear()
        check_trial(page, base + '?trial=1')
        if requests:
            raise AssertionError('체험판을 직접 열면 외부 연결을 시도하지 않아야 해요.')
    finally:
        context.close()
        if errors:
            raise AssertionError(errors)


def main():
    with static_site() as base, sync_playwright() as api:
        browser = api.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
        try:
            exercise(browser, base)
        finally:
            browser.close()
    print('설정 화면 검사 통과 · 체험판, 연결 상태, 복사, 재시도, 모바일, 비공개 설정 제외')


if __name__ == '__main__':
    main()
