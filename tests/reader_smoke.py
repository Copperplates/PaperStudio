from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import fitz,json,mimetypes
root=Path(__file__).resolve().parents[1]/'frontend'/'dist'
doc=fitz.open()
for i in range(14):
 page=doc.new_page(width=595,height=842)
 page.insert_text((45,60),f"Experiment | A Long Title for a Research Article | Page {i+1}",fontsize=16)
 for j in range(30):page.insert_text((45,100+21*j),"We examine the relationship between observations and results in this study.",fontsize=12)
data=doc.tobytes()
papers=[dict(id='vault::'+i,title='Research '+i+' — A Long Title for a Research Article with Multiple Sections and Examples',source_type='vault',has_en_pdf=True,has_zh_pdf=True,en_pdf=i+'.pdf',zh_pdf=i+'zh.pdf') for i in 'AB']
writes=[]
notes={}
def respond(route):
 u=urlparse(route.request.url)
 path=u.path
 if u.hostname!='localhost':return route.abort()
 if path=='/api/pdf/file':return route.fulfill(body=data,content_type='application/pdf')
 if path.startswith('/api/'):
  result={'/api/vault/papers':{'papers':papers},'/api/zotero/library':{'available':False,'items':[]},'/api/highlights':{'items':[]},'/api/pdf/toc':{'items':[]},'/api/pdf/translate-status':{'status':'idle'},'/api/notes':{'content':'Saved note','status':'reading','is_vault':True,'path':'example.md'}}.get(path,{})
  if path=='/api/notes' and route.request.method=='GET':
   result=notes.get(parse_qs(u.query)['paper_id'][0],result)
  if route.request.method=='POST':
   writes.append([path,route.request.post_data_json.get('paper_id')])
   result.update(route.request.post_data_json)
   notes[result['paper_id']]=result
  return route.fulfill(json=result)
 asset=(root/(path.strip('/') or 'index.html')).resolve()
 if root not in asset.parents or not asset.is_file():return route.abort()
 return route.fulfill(path=str(asset),content_type='application/javascript' if asset.suffix in ('.js','.mjs') else mimetypes.guess_type(str(asset))[0] or 'application/octet-stream')
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True)
 p=browser.new_page(viewport={'width':1480,'height':920})
 p.set_default_timeout(3000)
 p.route('**/*',respond)
 p.on('pageerror',lambda e:print('error',e))
 p.goto('http://localhost:8765/')
 p.get_by_text(papers[0]['title'],exact=True).first.click()
 p.wait_for_timeout(850)

 tool=p.locator('.reader-tools')
 pane=p.locator('[data-page-number="1"]').first.locator('..')
 for width,height in [(1480,920),(1366,768),(1080,680),(1920,1080)]:
  p.set_viewport_size({'width':width,'height':height})
  p.wait_for_timeout(450)
  print(width,tool.evaluate('element=>[element.clientWidth,element.scrollWidth]'),p.locator('[data-page-number="1"]').evaluate_all('rows=>rows.map(page=>[page.parentNode.clientWidth,page.parentNode.scrollWidth,page.clientWidth])'))
  assert tool.evaluate('element=>element.clientWidth>=element.scrollWidth')
  assert pane.evaluate('element=>element.clientWidth>=element.scrollWidth')
 p.set_viewport_size({'width':1480,'height':920})
 if not p.locator('aside').first.get_by_text(papers[0]['title'],exact=True).count():p.get_by_title('折叠/展开左侧文献库').click()
 if not p.get_by_role('button',name='AI 伴读',exact=True).count():p.get_by_title('折叠/展开右侧 AI 伴读与笔记').click()
 p.wait_for_timeout(400)
 p.get_by_title('引用和更多').click()
 assert p.get_by_text('IEEE',exact=True).evaluate('element=>{const box=element.getBoundingClientRect();return element.contains(document.elementFromPoint(box.x+12,box.y+8))}')
 p.keyboard.press('Escape')
 pane.evaluate('element=>element.scrollTop=3200')
 p.wait_for_timeout(300)
 p.locator('aside').last.get_by_text('笔记',exact=True).click()
 p.locator('textarea').first.fill('protected draft')
 p.get_by_text('专注阅读',exact=True).click()
 p.get_by_text('退出专注',exact=True).click()
 p.wait_for_timeout(300)
 assert p.locator('textarea').first.input_value()=='protected draft'
 p.locator('aside').first.get_by_text(papers[1]['title'],exact=True).first.click()
 p.wait_for_timeout(400)
 assert pane.evaluate('element=>element.scrollTop')==0
 pane.evaluate('element=>element.scrollTop=850')
 p.wait_for_timeout(300)
 p.locator('aside').first.get_by_text(papers[0]['title'],exact=True).first.click()
 p.wait_for_timeout(550)
 print('A restore',pane.evaluate('element=>element.scrollTop'))
 assert pane.evaluate('element=>element.scrollTop')==3200
 pane.evaluate('element=>element.scrollTop=0')
 p.set_viewport_size({'width':1080,'height':680})
 p.wait_for_timeout(300)
 p.get_by_title('折叠/展开右侧 AI 伴读与笔记').click()
 print('both at 1080',tool.evaluate('element=>[element.scrollWidth,element.clientWidth]'))
 assert tool.evaluate('element=>element.clientWidth>=element.scrollWidth')
 p.wait_for_timeout(450)
 p.get_by_title('框选范围',exact=True).click()
 rect=p.locator('canvas').first.bounding_box()
 p.mouse.move(rect['x']+15,rect['y']+20)
 p.mouse.down()
 p.mouse.move(rect['x']+150,rect['y']+110,steps=6)
 p.mouse.up()
 p.wait_for_timeout(200)
 assert p.locator('.reader-actions').evaluate('element=>element.clientWidth>=element.scrollWidth')
 p.get_by_title('摘录笔记',exact=True).click()
 p.wait_for_timeout(200)
 print('append',writes)
 p.get_by_text('专注阅读',exact=True).click()
 p.get_by_text('退出专注',exact=True).click()
 p.wait_for_timeout(250)
 print('reopen',writes)
 assert writes==[['/api/notes','vault::A'],['/api/notes','vault::A']]
 browser.close()
