from pathlib import Path
from playwright.sync_api import sync_playwright
import json,sys
root=Path(__file__).resolve().parents[1]
name=sys.argv[1] if len(sys.argv)>1 else 'amg'
folder=root/'screenshots'/name
folder.mkdir(parents=True,exist_ok=True)
errors=[];warnings=[];network=[]
report=dict(errors=errors,warnings=warnings,network=network,views={})
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True, args=['--use-angle=metal'])
    page=browser.new_page(viewport={'width':1920,'height':1080},device_scale_factor=1,offline=True)
    page.on('console',lambda msg: (errors if msg.type=='error' else warnings).append(msg.text) if msg.type in ('error','warning') else None)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('request',lambda r:network.append(r.url[:100]) if r.url.startswith('http') else None)
    import time
    t0=time.monotonic()
    page.goto((root/'mercedes-amg-gt3-webgpu.html').as_uri())
    print('load',page.title(),browser.version,errors,warnings,flush=True)
    page.wait_for_function("window.__AMG_SHOWCASE__?.ready",timeout=90000)
    report['startupSeconds']=round(time.monotonic()-t0,2)
    report['browser']=browser.version
    report['adapter']=page.evaluate("""async()=>{const a=await navigator.gpu.requestAdapter();const i=a.info;return [i.vendor,i.architecture,i.description,i.isFallbackAdapter,document.querySelector('canvas').width,document.querySelector('canvas').height]}""")
    print(report['adapter'],flush=True)
    page.evaluate('window.s=window.__AMG_SHOWCASE__')
    def view(env,cam,angle=0,hud=False,bench=False):
        key=f'{env}-{cam}-{angle}'+('-hud' if hud else '')
        page.evaluate("([env,c,a,h])=>{s.setHudHidden(!h);s.setEnv(env);s.setCamera(c);s.setLightAngle(a)}",[env,cam,angle,hud])
        startup=page.evaluate('''async()=>{const t=performance.now(),n=s.getStats().frames;await new Promise(r=>setTimeout(r,1100));return [(performance.now()-t),s.getStats().frames-n]}''')
        stats=page.evaluate('s.getStats()')
        stats['firstWindowMsFrames']=startup
        if bench:
            stats['measuredFPS']=page.evaluate("""async()=>{const start=performance.now(), n=s.getStats().frames;await new Promise(r=>setTimeout(r,3000));return +((s.getStats().frames-n)*1000/(performance.now()-start)).toFixed(1)}""")
        page.screenshot(path=folder/(key+'.png'))
        report['views'][key]=stats
        print(key,stats,flush=True)
    view('studio','hero',bench=True)
    view('studio','side',24)
    if name!='control':
        view('studio','hero',hud=True)
        view('studio','opposite',160)
        view('studio','front',0)
        view('studio','wheel',15)
        view('studio','rear',35)
        for env in ['sunset','neon']:
            view(env,'hero',bench=True)
            view(env,'rear',12)
        page.evaluate("s.setEnv('studio');s.setCamera('hero');s.setLightAngle(0);s.setHudHidden(true)")
        for key in ['selenite','green','yellow','black','blue','red']:
            page.evaluate("key=>s.setPaint(key)",key)
            page.wait_for_timeout(230)
            page.screenshot(path=folder/('paint-'+key+'.png'))
        page.evaluate("s.setPaint('livery');s.setCamera('front');s.setLights(false)")
        page.wait_for_timeout(300)
        page.screenshot(path=folder/'front-lights-off.png')
        page.evaluate("s.setLights(true);s.setHudHidden(false)")
        report['title']=page.title()
        report['ui']=page.locator('#loader,#hud,#toast,#webgpu-error').all_text_contents()
        for k in ['1','2','3','4','5','6','1','l','l','h','h']:
            page.keyboard.press(k)
            page.wait_for_timeout(160)
            report.setdefault('keys',[]).append([k,page.evaluate('[s.getStats().preset,s.getStats().lights,document.querySelector("#hud").className]')])
        page.evaluate('s.setHudHidden(false)')
        page.wait_for_timeout(400)
        for swatch in page.locator('.swatch').all():
            swatch.click()
            report.setdefault('paints',[]).append(page.evaluate('s.getStats().paint'))
        page.locator('[data-paint=livery]').click()
        for m in ['studio','sunset','neon','studio']:
            page.locator('[data-env='+m+']').click()
            page.wait_for_timeout(260)
            report.setdefault('scenes',[]).append(page.evaluate('s.getStats().env'))
        page.locator('#btn-autosweep').click()
        page.wait_for_timeout(520)
        report['sweep']=page.locator('#light-angle').input_value()
        page.locator('#btn-autosweep').click()
        page.locator('[data-cam=hero]').click()
        page.wait_for_timeout(1150)
        page.mouse.move(810,420)
        page.mouse.down()
        page.mouse.move(985,514,steps=12)
        page.mouse.up()
        page.mouse.wheel(0,130)
        page.wait_for_timeout(650)
        report['recorderAvailable']=page.evaluate("typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm') && !!document.querySelector('canvas').captureStream")
        page.keyboard.press('c')
        page.wait_for_timeout(1400)
        with page.expect_download(timeout=12000) as item:
            page.keyboard.press('c')
        clip=item.value
        report['recording']=[clip.suggested_filename,clip.path().stat().st_size,clip.path().read_bytes()[:4].hex()]
        print('recording',report['recording'],flush=True)
        page.evaluate("s.setCamera('hero');s.setLightAngle(0)")
        for w,h in [(390,844),(844,390)]:
            page.set_viewport_size(dict(width=w,height=h))
            page.wait_for_timeout(850)
            page.screenshot(path=folder/(str(w)+'-viewport.png'))
            page.locator('#compact-settings').click(timeout=4000)
            page.locator('[data-env=neon]').click(timeout=4000)
            page.locator('[data-env=studio]').click()
            page.locator('#compact-settings').click()
    print('errors',errors,'warnings',warnings,'external',network)
    (folder/'report.json').write_text(json.dumps(report,indent=2))
    browser.close()
