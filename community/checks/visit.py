"""Exercise visit observation in an isolated, local browser."""
from ui import test_server, sync_playwright, expect, shutil

import os
from collections import Counter
os.environ['MOA_COUNTS'] = '1'

with test_server() as origin, sync_playwright() as api:
    browser = api.chromium.launch(executable_path=shutil.which('chromium'))
    owner = browser.new_page(base_url=origin)
    assert owner.request.post('/api/signup', data={'name':'게시자','password':'example12345'}).ok
    assert owner.request.post('/api/posts', data=dict(title='개인검색어', body='비밀본문',
        type='made', url='https://example.com/secret-path', tags=[], feedback='')).ok
    p = browser.new_page(base_url=origin)
    p.set_default_timeout(4000)
    p.context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
    counts = Counter()
    def capture(response):
        if response.url == origin+'/metrics/counts':
            assert response.status == 204
            headers = response.request.all_headers()
            assert 'cookie' not in headers and 'referer' not in headers
            counts.update(response.request.post_data_json)
    p.on('response', capture)
    def flush():
        with p.expect_response(origin+'/metrics/counts'):
            p.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}))")
        p.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}))")
    p.goto('/')
    expect(p.locator('.card-link')).to_be_visible()
    p.wait_for_timeout(250)
    flush()
    assert counts['impression_card'] == 1, counts
    p.locator('.sort select').select_option('popular')
    expect(p.locator('#main[aria-busy=true]')).to_have_count(0)
    expect(p.locator('.sort select')).to_have_value('popular')
    p.locator('#search [name=q]').fill('개인검색어')
    p.locator('#search [name=q]').press('Enter')
    expect(p.locator('.query')).to_be_visible()
    p.locator('.excerpt').click()
    p.wait_for_selector('.detail')
    p.locator('[data-save]').click()
    expect(p.locator('[data-save]')).to_have_attribute('aria-pressed','true')
    p.locator('.external').click()
    p.bring_to_front()
    p.locator('.comment-form textarea').fill('비밀댓글')
    submit = p.locator('.comment-form [type=submit]')
    submit.click()
    p.wait_for_timeout(250)
    p.locator('dialog [data-switch]').click()
    p.locator('#auth [name=name]').fill('비밀이름')
    p.locator('#auth [name=password]').fill('secret-password')
    p.locator('#auth [type=submit]').click()
    expect(submit).to_have_text('댓글 등록')
    submit.click()
    expect(p.locator('.comment')).to_be_visible()
    with p.expect_response(origin+'/metrics/counts'):
        p.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    print(counts)
    for name in ['enter','pagehide','exit_detail','complete_feedback','complete_discovery',
                 'sort_popular','search_submit','post_click','save_success','auth_required','signup_success']:
        assert counts[name] == 1, name
    assert counts['impression_auth'] >= 1
    assert all(x not in str(counts) for x in ['개인검색어','비밀','secret','example.com'])
    browser.close()
