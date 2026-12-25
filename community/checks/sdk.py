import gzip, json
from pages_setup import static_site, sync_playwright, shutil, expect

with static_site(sdk=True) as base, sync_playwright() as api:
    b=api.chromium.launch(executable_path=shutil.which('chromium') or shutil.which('google-chrome'))
    p=b.new_page()
    p.set_default_timeout(4000)
    payload=[]
    def mock(r):
        url=r.request.url
        if url==base+'firebase.js':
            return r.fulfill(content_type='text/javascript',body="""export * from './routes.js';
            export const localTrial=false,googleLogin=true,emulator=false;
            export async function clientRequest(path){return path==='me'?{user:null}:{posts:[],total:0}}""")
        if url.startswith(base): return r.continue_()
        h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type'}
        if r.request.method=='OPTIONS': return r.fulfill(status=204,headers=h)
        if url == 'https://api2.amplitude.com/2/httpapi':
            assert not any(k in r.request.all_headers() for k in ['authorization','cookie','referer'])
            data = r.request.post_data_buffer
            payload.extend(json.loads(gzip.decompress(data) if data.startswith(b"\x1f\x8b") else data)["events"])
            return r.fulfill(json={'code':200},headers=h)
        if url.startswith('https://identitytoolkit.googleapis.com/'):
            return r.fulfill(json={'authorizedDomains':['crazydann.github.io']},headers=h)
        if 'documents:runQuery' in url: return r.fulfill(json=[{}],headers=h)
        return r.abort()
    p.route('**/*',mock)
    def visit():
        with p.expect_response('https://api2.amplitude.com/2/httpapi'):
            p.goto(base + '?q=secret')
        expect(p.locator('.filters a')).to_have_count(5)
        p.wait_for_timeout(600)
        print([e['event_type'] for e in payload])
        assert {'enter','screen_feed','impression_filters'} <= {e['event_type'] for e in payload}
        for e in payload:
            assert set(e) <= {'event_type','time','device_id','session_id','insert_id','ip','event_properties'}, set(e)
            assert e['ip'] == '0.0.0.0' and e['event_properties'] == {'app':'moadeck','schema_version':2}
        assert len({e['device_id'] for e in payload}) == 1
        assert 'secret' not in str(payload)
        assert not p.evaluate('Object.keys(localStorage).some(k => k.startsWith("AMP"))')
        device=payload[0]['device_id']
        payload.clear()
        return device
    assert visit()!=visit()
    p.evaluate("localStorage.setItem('moadeck:analytics:v1','off')")
    p.reload()
    p.wait_for_timeout(700)
    assert not payload
    b.close()
