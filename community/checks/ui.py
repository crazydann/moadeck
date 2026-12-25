"""python checks/ui.py [--worker] — 임시 DB에서 실행하는 모아덱 Chromium 회귀 검사."""

import argparse
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager, suppress
from http.client import HTTPConnection, HTTPException
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


COMMUNITY = Path(__file__).resolve().parents[1]


def wait_for_worker(server, port):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if server.poll() is not None:
            raise RuntimeError(f'Wrangler가 종료됐어요. 종료 코드 {server.returncode}')
        connection = HTTPConnection('127.0.0.1', port, timeout=1)
        try:
            connection.request('GET', '/api/posts')
            response = connection.getresponse()
            if response.status != 200 or json.load(response) != {'posts': [], 'total': 0}:
                raise RuntimeError('Worker의 임시 DB에서 빈 피드를 확인하지 못했어요.')
            return
        except (OSError, HTTPException):
            time.sleep(0.2)
        finally:
            connection.close()
    raise TimeoutError('30초 안에 로컬 Worker가 시작되지 않았어요.')


@contextmanager
def worker_server():
    if not (COMMUNITY.parent / 'wrangler.jsonc').is_file():
        raise FileNotFoundError('저장소 루트에 wrangler.jsonc 파일이 필요해요.')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix='moadeck-worker-') as folder:
        env = dict(os.environ, CI='true', CLOUDFLARE_CF_FETCH_ENABLED='false',
                   WRANGLER_SEND_METRICS='false', WRANGLER_HIDE_BANNER='true',
                   WRANGLER_WRITE_LOGS='false', XDG_CONFIG_HOME=folder,
                   WRANGLER_CACHE_DIR=folder, WRANGLER_REGISTRY_PATH=folder + '/registry')
        server = subprocess.Popen(
            ['wrangler', 'dev', '--local', '--port', str(port), '--ip', '127.0.0.1',
             '--persist-to', folder, '--log-level', 'error'],
            cwd=COMMUNITY.parent, env=env, stdin=subprocess.DEVNULL, start_new_session=True,
        )
        try:
            wait_for_worker(server, port)
            yield f'http://127.0.0.1:{port}'
        finally:
            # Wrangler가 실행한 workerd와 빌드 프로세스도 함께 종료한다.
            with suppress(ProcessLookupError):
                os.killpg(server.pid, signal.SIGTERM)
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                with suppress(ProcessLookupError):
                    os.killpg(server.pid, signal.SIGKILL)
                server.wait()


@contextmanager
def test_server():
    with tempfile.TemporaryDirectory(prefix='moadeck-ui-') as folder:
        env = dict(os.environ, HOST='127.0.0.1', PORT='0',
                   MOA_DB=str(Path(folder) / 'example.sqlite'))
        server = subprocess.Popen(
            ['node', 'start.js'], cwd=COMMUNITY,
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

    reader.goto('/')
    reader.locator('.post [data-save]').click()
    expect(reader.locator('[data-save]')).to_have_attribute('aria-pressed', 'true')
    expect(reader.locator('dialog')).not_to_be_visible()
    reader.goto('/saved')
    expect(reader.locator('.open-post')).to_have_text(title)
    reader.locator('.post').click(position={'x': 9, 'y': 14})
    expect(reader).to_have_url(post_url)
    reader.go_back()
    reader.locator('.excerpt').click()
    expect(reader.locator('.detail h1')).to_have_text(title)
    draft = reader.locator('.comment-form textarea')
    draft.fill('가입 전 댓글 예시')
    reader.locator('.comment-form [type=submit]').click()
    expect(reader.locator('#auth')).to_be_visible()
    reader.keyboard.press('Escape')
    expect(draft).to_have_value('가입 전 댓글 예시')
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
    expect(reader.locator('#auth')).not_to_be_visible()
    editor = reader.locator('#editor')
    editor.locator('label:has([value=free])').click()
    editor.locator('[name=title]').fill('가입 전 예시 글')
    editor.locator('[name=body]').fill('작성 중인 본문')
    editor.locator('[type=submit]').click()
    reader.locator('dialog [data-switch]').click()
    reader.locator('#auth [name=name]').fill('예시_새회원')
    reader.locator('#auth [name=password]').fill(secrets.token_hex(16))
    reader.locator('#auth [type=submit]').click()
    expect(reader.locator('[data-profile]')).to_be_visible()
    expect(editor.locator('[type=submit]')).to_have_text('등록하기')
    expect(editor.locator('[name=body]')).to_have_value('작성 중인 본문')
    expect(editor.locator('[value=free]')).to_be_checked()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--worker', action='store_true', help='로컬 Wrangler Worker로 검사')
    launch = worker_server if parser.parse_args().worker else test_server
    with launch() as origin, sync_playwright() as api:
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
