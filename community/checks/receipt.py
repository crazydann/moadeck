"""Manual release check. Load only the public SDK and send one labelled event."""
import shutil
from playwright.sync_api import sync_playwright

base = 'https://crazydann.github.io/moadeck/'
endpoint = 'https://api2.amplitude.com/2/httpapi'
with sync_playwright() as api:
    browser = api.chromium.launch(executable_path=shutil.which('chromium') or shutil.which('google-chrome'))
    page = browser.new_page()
    page.route(base, lambda route: route.fulfill(content_type='text/html', body='<title>SDK check</title>'))
    page.goto(base)
    with page.expect_response(lambda r: r.url == endpoint and r.request.method == 'POST', timeout=20000) as receipt:
        page.evaluate("""async () => {
            const {start} = await import('./product-sdk.js');
            const sdk = await start();
            sdk.track('sdk_delivery_check');
        }""")
    response = receipt.value
    print(f'::notice::Amplitude HTTP {response.status}')
    assert response.ok and response.json().get('events_ingested') == 1
    print('::notice::Amplitude accepted 1 sdk_delivery_check')
    browser.close()
