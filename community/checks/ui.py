"""python checks/ui.py — 별도 임시 DB에서 실행하는 모아덱 Chromium 회귀 검사."""

import os
import re
import secrets
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


@contextmanager
def test_server():
    with tempfile.TemporaryDirectory(prefix='moadeck-ui-') as folder:
        env = dict(os.environ, HOST='127.0.0.1', PORT='0',
                   MOA_DB=str(Path(folder) / 'example.sqlite'))
        server = subprocess.Popen(
            ['node', 'start.js'], cwd=Path(__file__).resolve().parents[1],
            env=env, stdout=subprocess.PIPE, text=True,
        )
        try:
            line = server.stdout.readline().strip()
            match = re.fullmatch(r'MoaDeck (http://127\.0\.0\.1:\d+)', line)
            if not match:
                raise RuntimeError('테스트 서버가 시작되지 않았어요.')
            yield match[1]
        finally:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


def check_width(page):
    sizes = page.evaluate('() => [document.documentElement.scrollWidth, innerWidth]')
    if sizes[0] > sizes[1]:
        raise AssertionError(f'{page.url} 가로 넘침 {sizes}')


def signup(page, name):
    page.goto('/')
    page.locator('#header [data-login]').click()
    page.locator('dialog [data-switch]').click()
    auth = page.locator('#auth')
    auth.locator('[name=name]').fill(name)
    auth.locator('[name=password]').fill(secrets.token_hex(16))
    auth.locator('button[type=submit]').click()
    expect(auth).not_to_be_visible()


def comment(form, text):
    form.locator('[name=body]').fill(text)
    form.locator('button[type=submit]').click()
    expect(form.page.get_by_text(text, exact=True)).to_be_visible()


def exercise(author, reader):
    signup(author, '예시_제작자')
    author.goto('/write?type=test')
    editor = author.locator('#editor')
    expect(editor.locator('[name=type][value=test]')).to_be_checked()
    for kind in ('free', 'need', 'made', 'test'):
        editor.locator(f'label:has([name=type][value={kind}])').click()
        expect(editor.locator('[name=url]')).to_have_js_property('required', kind in ('test', 'made'))
        expect(editor.locator('[name=feedback]')).to_have_js_property('required', kind == 'test')
    title = '예시 시간표에 수업을 추가해 주세요'
    editor.locator('[name=title]').fill(title)
    editor.locator('[name=url]').fill('https://example.com/calendar')
    editor.locator('[name=body]').fill('예시 본문 <b>태그가 그대로 보여야 해요</b>')
    editor.locator('[name=feedback]').fill('예시 질문 · 수업을 찾기 쉬웠나요?')
    editor.locator('[name=tags]').fill('예시시간표')
    editor.locator('button[type=submit]').click()
    expect(author).to_have_url(re.compile(r'/posts/\d+$'))
    expect(author.get_by_text('<b>태그가 그대로 보여야 해요</b>')).to_be_visible()
    post_url = author.url

    signup(reader, '예시_독자')
    expect(reader.locator('.open-post')).to_have_text(title)
    check_width(reader)
    reader.locator('.filters').get_by_text('필요해요').click()
    expect(reader.locator('.empty')).to_be_visible()
    reader.locator('.filters').get_by_text('써주세요').click()
    expect(reader.locator('.open-post')).to_have_text(title)
    reader.locator('.open-post').click()
    expect(reader).to_have_url(post_url)
    save = reader.locator('button[data-save]')
    save.click()
    expect(save).to_have_attribute('aria-pressed', 'true')
    check_width(reader)
    feedback = '예시 피드백 · 수업 목록을 찾기 쉬워요.'
    comment(reader.locator('form.comment-form'), feedback)
    reader.goto('/saved')
    expect(reader.locator('.open-post')).to_have_text(title)

    author.reload()
    expect(author.get_by_text(feedback, exact=True)).to_be_visible()
    author.locator('[data-reply]').click()
    reply = '예시 답글 · 의견 감사합니다.'
    comment(author.locator('form.comment-form').last, reply)
    author.goto('/mine')
    author.locator('.post .edit').click()
    updated = '예시 시간표를 개선했어요'
    editor.locator('[name=title]').fill(updated)
    editor.locator('button[type=submit]').click()
    expect(author).to_have_url(post_url)
    expect(author.get_by_text(updated, exact=True)).to_be_visible()

    author.goto('/')
    query = author.locator('#search [name=q]')
    query.fill('예시시간표')
    query.press('Enter')
    expect(author.locator('.query')).to_contain_text('예시시간표')
    expect(author.locator('.open-post')).to_have_text(updated)
    reader.goto(post_url)
    expect(reader.get_by_text(reply, exact=True)).to_be_visible()
    expect(save).to_have_attribute('aria-pressed', 'true')
    expect(reader.locator('.comment .comment .byline b')).to_have_text('제작자')
    expect(reader.locator('[data-delete]')).to_have_count(0)
    check_width(reader)
    reader.locator('[data-share]').click()
    expect(reader.locator('#toast')).to_contain_text('복사')
    if reader.evaluate('navigator.clipboard.readText()') != post_url:
        raise AssertionError('공유 링크가 상세 화면 주소와 달라요.')
    reader.goto('/saved')
    reader.locator('button[data-save]').click()
    expect(reader.locator('.empty')).to_contain_text('저장한 글이 없어요')

    author.goto(post_url)
    author.locator('[data-delete]').click()
    author.locator('[data-confirm]').click()
    expect(author.locator('.empty')).to_contain_text('작성한 글이 없어요')
    reader.goto(post_url)
    expect(reader.locator('.empty')).to_contain_text('게시글을 찾을 수 없어요')
    reader.locator('[data-profile]').click()
    reader.locator('[data-logout]').click()
    expect(reader.locator('#header [data-login]')).to_be_visible()
    reader.locator('#header [href="/write"]').click()
    expect(reader.locator('#auth')).to_be_visible()


def main():
    with test_server() as origin, sync_playwright() as api:
        browser = api.chromium.launch(executable_path=shutil.which('chromium'))
        errors = []

        def new_page(width):
            page = browser.new_page(base_url=origin, viewport={'width': width, 'height': 850},
                                    permissions=['clipboard-read', 'clipboard-write'])
            page.route('**/*', lambda route: route.continue_()
                       if route.request.url.startswith(origin + '/') else route.abort())
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_default_timeout(8000)
            return page

        try:
            exercise(new_page(1280), new_page(360))
            if errors:
                raise AssertionError(errors)
        finally:
            browser.close()
    print('화면 검사 통과 · 가입, 작성, 검색, 필터, 저장, 댓글, 제작자 답글, 수정, 공유, 삭제, 로그아웃, 모바일 폭')


if __name__ == '__main__':
    main()
