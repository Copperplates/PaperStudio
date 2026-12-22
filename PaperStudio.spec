# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_data_files

datas = [('assets/PaperStudio.ico', 'assets'), ('frontend/dist', 'frontend/dist'), ('.pack/Lib/site-packages/citeproc_styles/styles/ieee.csl', 'citeproc_styles/styles'), ('.pack/Lib/site-packages/citeproc_styles/styles/apa.csl', 'citeproc_styles/styles'), ('.pack/Lib/site-packages/citeproc_styles/styles/china-national-standard-gb-t-7714-2015-numeric.csl', 'citeproc_styles/styles')]
datas += collect_data_files('citeproc')
datas += collect_data_files('webview')


a = Analysis(
    ['desktop.py'],
    pathex=[],
    binaries=[],
    datas=datas,
    hiddenimports=['webview.platforms.edgechromium', 'win32crypt'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['pymupdf4llm', 'pymupdf_layout', 'onnxruntime', 'numpy', 'pytest'],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='PaperStudio',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['assets/PaperStudio.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='PaperStudio',
)
