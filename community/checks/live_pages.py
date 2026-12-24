"""공개된 모아덱의 렌더링만 확인한다. 로그인과 글 등록은 시도하지 않는다."""

import shutil
from playwright.sync_api import expect, sync_playwright

BASE = 'https://crazydann.github.io/moadeck/'

with sync_playwright() as runner:
    browser = runner.chromium.launch(
        executable_path=shutil.which('google-chrome') or shutil.which('chromium')
    )
    try:
        for width in (1280, 390):
            page = browser.new_page(viewport={'width': width, 'height': 850})
            response = page.goto(BASE, wait_until='domcontentloaded')
            if not response or not response.ok:
                raise RuntimeError('모아덱 공개 주소에 접속하지 못했어요.')
            expect(page.locator('.feed-title h2')).to_have_text('커뮤니티', timeout=20000)
            expect(page.locator('.filters a')).to_have_count(5)
            if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
                raise AssertionError(f'{width}px에서 가로 스크롤이 생깁니다.')
            page.locator('.banner a').click()
            expect(page.locator('.guide h1')).to_have_text('모아덱 이용 가이드')
            page.close()
    finally:
        browser.close()
