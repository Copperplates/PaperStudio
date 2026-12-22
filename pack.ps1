$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$python = Join-Path $PSScriptRoot '.pack\Scripts\python.exe'
$styles = '.pack\Lib\site-packages\citeproc_styles\styles'
$extra = @()
foreach ($style in 'ieee','apa','china-national-standard-gb-t-7714-2015-numeric') {
    $extra += '--add-data'
    $extra += "$styles\$style.csl;citeproc_styles\styles"
}
& $python -m PyInstaller --noconfirm --windowed --onedir --name PaperStudio --log-level WARN --icon assets\PaperStudio.ico --add-data "assets\PaperStudio.ico;assets" --add-data "frontend\dist;frontend\dist" --collect-data citeproc --collect-data webview --hidden-import webview.platforms.edgechromium --hidden-import win32crypt --exclude-module pymupdf4llm --exclude-module pymupdf_layout --exclude-module onnxruntime --exclude-module numpy --exclude-module pytest @extra desktop.py
if ($LASTEXITCODE) {throw 'PyInstaller build failed'}
if (Test-Path '.pack\inno\tools\ISCC.exe') {
    & '.pack\inno\tools\ISCC.exe' /Qp PaperStudio.iss
    if ($LASTEXITCODE) {throw 'Inno Setup build failed'}
}
