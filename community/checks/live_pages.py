"""공개된 모아덱의 화면과 읽기 전용 연결 상태를 확인한다. 로그인과 쓰기는 시도하지 않는다."""

import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

BASE = 'https://crazydann.github.io/moadeck/'
CODES = {'ok', 'missing', 'disabled', 'denied', 'key', 'quota', 'network', 'unknown', 'pending', 'index'}


def check_setup(page):
    def asset_status(response):
        parsed = urlsplit(response.url)
        if parsed.hostname == 'crazydann.github.io' and not response.ok:
            name = Path(parsed.path).name
            if name in {'setup.html', 'firestore.rules', 'status.js', 'setup.js', 'web-config.js'}:
                print(f'::error title=Setup asset::{name} HTTP {response.status}')

    page.on('response', asset_status)
    result = page.goto(BASE + 'setup.html', wait_until='domcontentloaded')
    if not result or not result.ok:
        raise RuntimeError('공개 설정 화면을 열 수 없어요.')
    expect(page.locator('#retry')).to_be_visible(timeout=10000)
    expect(page.locator('#index-state')).to_have_attribute('data-code', re.compile(
        '^(?:' + '|'.join(CODES) + ')$'), timeout=20000)
    values = []
    for name in ('auth', 'domain', 'db', 'index'):
        code = page.locator(f'#{name}-state').get_attribute('data-code')
        if code not in CODES:
            raise AssertionError('정의되지 않은 연결 상태입니다.')
        values.append(f'{name}={code}')
    print('::notice title=Firebase setup::' + ' '.join(values))
    expect(page.locator('#copy-rules')).to_be_enabled(timeout=10000)
    rules = Path(__file__).resolve().parents[1] / 'firebase/firestore.rules'
    if page.locator('#rules').text_content() != rules.read_text():
        raise AssertionError('공개한 규칙 복사본이 저장소 원본과 달라요.')
    if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
        raise AssertionError('모바일 설정 화면에서 가로 스크롤이 생깁니다.')


with sync_playwright() as runner:
    browser = runner.chromium.launch(
        executable_path=shutil.which('google-chrome') or shutil.which('chromium')
    )
    stage = 'open browser'
    try:
        for width in (1280, 390):
            page = browser.new_page(viewport={'width': width, 'height': 850})
            stage = f"{width}px home"
            response = page.goto(BASE, wait_until='domcontentloaded')
            if not response or not response.ok:
                raise RuntimeError('모아덱 공개 주소에 접속하지 못했어요.')
            expect(page.locator('.feed-title h2')).to_have_text('커뮤니티', timeout=20000)
            expect(page.locator('.filters a')).to_have_count(5)
            if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
                raise AssertionError(f'{width}px에서 가로 스크롤이 생깁니다.')
            mode = 'trial' if page.locator('.trial-note').is_visible() else 'firebase'
            print(f'::notice title=GitHub Pages::{width}px mode={mode}')
            stage = f"{width}px guide"
            page.locator('.banner a').click()
            expect(page.locator('.guide h1')).to_have_text('모아덱 이용 가이드')
            if width == 390:
                stage = 'setup page'
                check_setup(page)
            page.close()
    except Exception as error:
        print(f'::error title=Public site::{stage} {type(error).__name__} at line {error.__traceback__.tb_lineno}')
        raise
    finally:
        browser.close()
