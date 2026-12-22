from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
with sync_playwright() as engine:
    browser = engine.chromium.launch()
    page = browser.new_page(viewport={"width":1024,"height":1024})
    page.set_content('<style>body{margin:0}</style>'+ (root/'PaperStudio.svg').read_text())
    page.screenshot(path=root/'PaperStudio.png',omit_background=True)
    browser.close()
with Image.open(root/"PaperStudio.png") as image:
    image.save(root/"PaperStudio.ico",sizes=[(size,size) for size in (16,24,32,48,64,128,256)])
