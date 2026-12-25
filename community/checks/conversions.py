"""Check real SDK payloads with isolated post storage. Explicit QA uploads only."""
from pages_setup import static_site, sync_playwright, shutil, expect
import gzip, json, sys

endpoint = 'https://api2.amplitude.com/2/httpapi'
live = sys.argv[1:] == ['--verify-receipt']
events = []
with static_site(sdk=True) as base, sync_playwright() as api:
    b = api.chromium.launch(executable_path=shutil.which('chromium') or shutil.which('google-chrome'))
    p = b.new_page()
    p.set_default_timeout(6000)
    def mock(r):
        url=r.request.url
        if url == base+'firebase.js':
            return r.fulfill(content_type='text/javascript',body="""export * from './routes.js';
            export const localTrial=false,googleLogin=true,emulator=false;
            const user={id:'qa',name:'Tester'};
            let attempt=0,post;
            export async function clientRequest(path,method,data){
              if(path==='me')return {user};
              if(path==='posts' && method==='POST'){
                if(!attempt++)throw Error('Test rejected');
                post={...data,id:'example123',author:user,createdAt:Date.now(),commentCount:0,viewCount:0};
                return {post};
              }
              if(path==='posts/example123')return {post,comments:[]};
              return {posts:post?[post]:[],total:post?1:0};
            }""")
        if url.startswith(base):return r.continue_()
        h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type'}
        if url==endpoint:
            data=r.request.post_data_buffer
            events.extend(json.loads(gzip.decompress(data) if data.startswith(b'\x1f\x8b') else data)['events'])
            return r.fulfill(json={'code':200},headers=h)
        if url.startswith('https://identitytoolkit.googleapis.com/'):
            return r.fulfill(json={'authorizedDomains':['crazydann.github.io']},headers=h)
        if 'documents:runQuery' in url:return r.fulfill(json=[{}],headers=h)
        return r.abort()
    b.contexts[0].route('**/*',mock)
    p.goto(base+'#/write?type=made')
    form=p.locator('#editor')
    for field,value in [('title','비공개 테스트'),('body','비공개 테스트 본문입니다.'),('url','https://example.invalid/private')]:
        form.locator('[name='+field+']').fill(value)
    submit=form.locator('button[type=submit]')
    submit.click()
    expect(form.locator('.error')).to_have_text('Test rejected')
    p.wait_for_timeout(800)
    assert 'publish_success' not in [e['event_type'] for e in events]
    submit.click()
    p.locator('.detail .external').click()
    p.bring_to_front()
    p.wait_for_timeout(900)
    types=[e['event_type'] for e in events]
    print(types)
    for name in ['publish_failure','publish_success','service_click']:
        assert types.count(name)==1,name
    assert types.count('publish_attempt')==2
    assert types.index('publish_failure')<types.index('publish_success')<types.index('service_click')
    if live:
        # Only the two validated names, with a separate QA app and no content.
        site='https://crazydann.github.io/moadeck/'
        sdk=api.request.new_context().get(site+'product-sdk.js')
        assert sdk.ok
        source=sdk.text()
        marker='app:"moadeck",schema_version:2'
        assert source.count(marker)==1
        qa=b.new_page()
        qa.route(site,lambda r:r.fulfill(content_type='text/html',body='<title>QA</title>'))
        qa.route(site+'product-sdk.js',lambda r:r.fulfill(content_type='text/javascript',
                 body=source.replace(marker,'app:"moadeck_qa",schema_version:2')))
        qa.goto(site)
        with qa.expect_response(lambda r:r.url==endpoint and r.request.method=='POST',timeout=20000) as receipt:
            qa.evaluate("""async names=>{
                const {start}=await import('./product-sdk.js');
                const client=await start();
                for(const name of names) client.track(name);
            }""", [n for n in types if n in ('publish_success','service_click')])
        resp=receipt.value
        assert resp.ok and resp.json()['events_ingested']==2
        print('::notice::QA receipt confirmed for service_click and publish_success')
    b.close()
