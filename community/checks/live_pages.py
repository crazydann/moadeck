"""공개된 모아덱의 화면과 읽기 전용 연결 상태를 확인한다. 로그인과 쓰기는 시도하지 않는다."""

import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import Error as PlaywrightError, expect, sync_playwright

BASE = 'https://crazydann.github.io/moadeck/'
CODES = {'ok', 'missing', 'disabled', 'denied', 'key', 'quota', 'network', 'unknown', 'pending', 'index'}


def index_status(response):
    # Never log a request URL, a post or an unfiltered Firebase error.
    try:
        body = response.json()
    except (ValueError, PlaywrightError):
        return 'unknown'
    rows = body if isinstance(body, list) else [body]
    error = next((row['error'] for row in rows if isinstance(row, dict) and row.get('error')), None)
    if not error:
        return 'ok' if response.ok and isinstance(body, list) else 'unknown'
    message = error.get('message', '').lower()
    if error.get('status') == 'FAILED_PRECONDITION' and 'index' in message:
        if 'building' in message or 'not ready' in message:
            return 'building'
        if 'create' in message and 'requires' in message:
            return 'missing'
        return 'index'
    return 'unknown'


def check_setup(page):
    probes = {}

    def asset_status(response):
        parsed = urlsplit(response.url)
        if (parsed.hostname == 'firestore.googleapis.com' and parsed.path.endswith('/documents:runQuery')
                and response.request.method == 'POST'):
            order = response.request.post_data_json['structuredQuery'].get('orderBy', [])
            fields = [item['field']['fieldPath'] for item in order]
            if fields == ['createdAt']:
                probes['latest'] = response
            elif fields == ['lastCommentAt', 'createdAt']:
                probes['comments'] = response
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
    for name, probe in probes.items():
        print(f'::notice title=Firestore index::{name}={index_status(probe)}')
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
            unexpected = []
            # Never send automated browsing events to production.
            page.add_init_script("Object.defineProperty(navigator, 'globalPrivacyControl', {value:true})")

            def block_collector(route):
                unexpected.append('upload')
                route.abort()

            page.route('https://*.amplitude.com/**', block_collector)
            page.on('request', lambda r: unexpected.append('sdk') if r.url in (BASE + 'product-sdk.js', BASE + 'amplitude-sdk.js', BASE + 'analytics.js') else None)
            if width == 390:
                page.add_init_script("localStorage.setItem('moadeck:analytics:v1', JSON.stringify({id: crypto.randomUUID(), until: Date.now()+86400000}))")
            response = page.goto(BASE, wait_until='domcontentloaded')
            if not response or not response.ok:
                raise RuntimeError('모아덱 공개 주소에 접속하지 못했어요.')
            expect(page.locator('.feed-title h2')).to_have_text('커뮤니티', timeout=20000)
            expect(page.locator('.filters a')).to_have_count(5)
            if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
                raise AssertionError(f'{width}px에서 가로 스크롤이 생깁니다.')
            mode = 'trial' if page.locator('.trial-note').is_visible() else 'firebase'
            print(f'::notice title=GitHub Pages::{width}px mode={mode}')
            if mode == 'firebase':
                expect(page.locator('meta[name=moadeck-amplitude-key], .analytics-choice, .analytics-settings')).to_have_count(0)
                if width == 390:
                    assert page.evaluate("localStorage.getItem('moadeck:analytics:v1')") is None
                stage = f"{width}px comments"
                sort = page.get_by_role('combobox', name='정렬')
                expect(sort).to_have_value('latest')
                sort.select_option('comments')
                expect(page.locator('#main[aria-busy=true]')).to_have_count(0, timeout=20000)
                expect(sort).to_have_value('comments')
                expect(page.locator('.feed-title h2')).to_have_text('커뮤니티')
                stage = f"{width}px popular"
                sort.select_option('popular')
                expect(page.locator('#main[aria-busy=true]')).to_have_count(0, timeout=20000)
                expect(sort).to_have_value('popular')
                expect(page.locator('.feed-title h2')).to_have_text('커뮤니티')
                cards = page.locator('.post')
                counters = cards.locator('[data-views]')
                expect(counters).to_have_count(cards.count())
                counts = [int(text.replace(',', '')) for text in counters.all_text_contents()]
                if counts != sorted(counts, reverse=True):
                    raise AssertionError('조회수가 높은 글부터 표시되어야 합니다.')
                if page.evaluate('document.documentElement.scrollWidth > innerWidth'):
                    raise AssertionError('인기순 화면 가로 스크롤')
                print(f'::notice title=Popular::{width}px posts={len(counts)}')
            stage = f"{width}px guide"
            page.locator('.feed-footer a').click()
            expect(page.locator('.guide h1')).to_have_text('모아덱 이용 가이드')
            if width == 390:
                stage = 'setup page'
                check_setup(page)
                stage = 'public aggregates'
                page.goto(BASE + 'stats.html')
                expect(page.locator('#report')).to_be_visible(timeout=30000)
                expect(page.locator('#types tr')).to_have_count(5)
                print('::notice title=Public counts::available')

            if unexpected:
                raise AssertionError('분석 모듈 또는 전송 요청이 감지됐어요.')
            page.close()
    except Exception as error:
        print(f'::error title=Public site::{stage} {type(error).__name__} at line {error.__traceback__.tb_lineno}')
        raise
    finally:
        browser.close()
