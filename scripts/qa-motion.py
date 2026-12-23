"""Offline hardware smoke test. Measure animation-loop completions while both rigs move."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
out=root/'screenshots/amg'
data={'errors':[],'warnings':[],'runs':{}}
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True,args=['--use-angle=metal'])
    page=browser.new_page(viewport={'width':1920,'height':1080},device_scale_factor=1,offline=True)
    page.on('pageerror',lambda err:data['errors'].append(str(err)))
    page.on('console',lambda msg:data['errors' if msg.type=='error' else 'warnings'].append(msg.text) if msg.type in ('error','warning') else None)
    page.goto((root/'mercedes-amg-gt3-webgpu.html').as_uri())
    page.wait_for_function('window.__AMG_SHOWCASE__?.ready',timeout=60000)
    page.evaluate('window.s=window.__AMG_SHOWCASE__')
    page.locator('#btn-autosweep').click()
    for mode in ['studio','sunset','neon']:
        page.locator('[data-env='+mode+']').click()
        page.locator('[data-cam=tour]').click()
        page.wait_for_timeout(1400)
        sample=page.evaluate("""async()=>{const tick=()=>[performance.now(),s.getStats().frames,document.querySelector('#light-angle').value];const points=[tick()];for(let i=0;i<5;i++){await new Promise(r=>setTimeout(r,1000));points.push(tick())}return {meta:s.getStats(),points}}""")
        p0,p1=sample['points'][0],sample['points'][-1]
        sample['fps']=round(1000*(p1[1]-p0[1])/(p1[0]-p0[0]),1)
        data['runs'][mode]=sample
        print(mode,sample,flush=True)
    page.locator('#btn-autosweep').click()
    page.keyboard.press('1')
    page.wait_for_timeout(1200)
    page.locator('summary').click()
    data['credits']=page.locator('.credits').inner_text()
    page.locator('summary').click()
    browser.close()
(out/'motion.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
print(data['errors'],data['warnings'])
