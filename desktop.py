from __future__ import annotations

import argparse
import ctypes
import os
import logging
import multiprocessing
import shutil
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path

import httpx
import uvicorn

# Ensure tools/paper_studio is importable
APP_DIR = Path(__file__).resolve().parent
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))


def find_free_port(preferred: int = 8765) -> int:
    for port in range(preferred, preferred + 40):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise RuntimeError("没有可用的本机端口，请稍后再试")


def wait_for_server(url: str, timeout: float = 12.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = httpx.get(f"{url}/api/health", timeout=1.0)
            if r.status_code == 200:
                return True
        except Exception:
            pass
        time.sleep(0.15)
    return False


def main() -> None:
    parser = argparse.ArgumentParser(description="PaperStudio Desktop Workbench")
    parser.add_argument("--import-data", type=Path)
    parser.add_argument("--web", action="store_true", help="Open in system browser instead of native window")
    parser.add_argument("--port", type=int, default=8765, help="Preferred local port")
    args = parser.parse_args()

    if not args.web and sys.platform == "win32":
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("PaperStudio.Reader")
        mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\PaperStudio.Reader")
        if mutex and ctypes.windll.kernel32.GetLastError() == 183:
            handle = ctypes.windll.user32.FindWindowW(None,"PaperStudio — 双语论文精读与知识串联工作台")
            if handle:
                ctypes.windll.user32.ShowWindow(handle, 9)
                ctypes.windll.user32.SetForegroundWindow(handle)
            return
    from backend.config import DATA_DIR, FROZEN
    if FROZEN and not DATA_DIR.exists() and not os.getenv("PAPERSTUDIO_DATA"):
        candidates = [args.import_data.parent] if args.import_data else Path(sys.executable).parents
        for folder in candidates:
            previous = folder / ".paper_studio"
            if (previous / "settings.json").is_file():
                import json
                from backend.config import atomic
                staging = DATA_DIR.with_name("PaperStudio-import-" + str(os.getpid()))
                shutil.copytree(previous, staging, ignore=shutil.ignore_patterns("settings.json", "WebView", "*.log"))
                settings = json.loads((previous/"settings.json").read_text(encoding="utf-8-sig"))
                for entry in settings.get("paper_bindings",{}).values():
                    for field in ("en_pdf","zh_pdf","original_translation"):
                        value=entry.get(field)
                        if value and Path(value).is_relative_to(previous):
                            entry[field] = str(DATA_DIR / Path(value).relative_to(previous))
                from backend.config import protect
                if settings.get("llm_api_key"):
                    settings["protected_key"]=protect(settings.pop("llm_api_key"))
                atomic(staging/"settings.json",json.dumps(settings,ensure_ascii=False,indent=2))
                staging.rename(DATA_DIR)
                break
    DATA_DIR.mkdir(exist_ok=True, parents=True)
    if args.import_data:
        return
    if not sys.stderr:
        sys.stderr = sys.stdout = open(DATA_DIR / "desktop.log", "a", encoding="utf-8")
    port = find_free_port(args.port)
    url = f"http://127.0.0.1:{port}"

    if not args.web and sys.platform=="win32":
        import winreg
        available=False
        for hive in (winreg.HKEY_LOCAL_MACHINE,winreg.HKEY_CURRENT_USER):
            for branch in (r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients", r"SOFTWARE\Microsoft\EdgeUpdate\Clients"):
                try:
                    with winreg.OpenKey(hive,branch) as clients:
                        for index in range(winreg.QueryInfoKey(clients)[0]):
                            with winreg.OpenKey(clients,winreg.EnumKey(clients,index)) as product:
                                try:
                                    available |= "WebView2" in winreg.QueryValueEx(product,"name")[0]
                                except OSError:
                                    continue
                except OSError:
                    continue
        if not available and not any((Path(os.getenv(name,""))/"Microsoft/EdgeWebView/Application").is_dir() for name in ("ProgramFiles(x86)","ProgramFiles","LOCALAPPDATA")):
            raise RuntimeError("缺少 WebView2，请从 Microsoft Edge 官网安装运行时")
    from backend.main import app  # noqa: E402

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", log_config=None)
    server = uvicorn.Server(config)

    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    if not wait_for_server(url):
        raise RuntimeError("启动超时，请关闭占用端口的应用并重试")

    if args.web:
        print(f"PaperStudio 已启动（浏览器模式）：{url}")
        webbrowser.open(url)
        try:
            while t.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            server.should_exit = True
        return

    import webview  # noqa: E402

    _win_holder: dict[str, object] = {"win": None}

    class DesktopApi:
        def pick_pdf(self, title: str = "选择 PDF 文件") -> str:
            win_obj = _win_holder.get("win")
            if not win_obj:
                return ""
            dlg = getattr(webview, "FileDialog", None)
            open_mode = dlg.OPEN if dlg else webview.OPEN_DIALOG
            res = win_obj.create_file_dialog(
                open_mode,
                allow_multiple=False,
                file_types=("PDF 文件 (*.pdf)", "所有文件 (*.*)"),
            )
            if res and len(res) > 0:
                return str(res[0])
            return ""

        def pick_exe(self, title: str = "选择可执行文件") -> str:
            win_obj = _win_holder.get("win")
            if not win_obj:
                return ""
            dlg = getattr(webview, "FileDialog", None)
            open_mode = dlg.OPEN if dlg else webview.OPEN_DIALOG
            res = win_obj.create_file_dialog(
                open_mode,
                allow_multiple=False,
                file_types=("可执行文件 (*.exe)", "所有文件 (*.*)"),
            )
            if res and len(res) > 0:
                return str(res[0])
            return ""

        def pick_many(self):
            result = _win_holder["win"].create_file_dialog(webview.FileDialog.OPEN,
                allow_multiple=True,file_types=("PDF (*.pdf)",))
            return list(result or [])

        def open_note(self, paper_id, folder=False):
            from backend.services.vault_service import get_paper_note
            path = Path(get_paper_note(paper_id)["path"]).resolve()
            if path.suffix.lower() != ".md" or not path.is_file():
                return False
            os.startfile(str(path.parent if folder else path))
            return True

        def save_table(self, content, format_name):
            extension = "tex" if format_name == "latex" else "md"
            result = _win_holder["win"].create_file_dialog(webview.FileDialog.SAVE, save_filename="文献对比."+extension,
                file_types=(f"Table (*.{extension})",))
            if not result:
                return False
            path = Path(result if isinstance(result,str) else result[0])
            if path.suffix.lower() != "."+extension:
                raise ValueError("请选择正确的文件扩展名")
            from backend.config import atomic
            atomic(path, content)
            return True

        def pick_folder(self) -> str:
            win_obj = _win_holder.get("win")
            if not win_obj:
                return ""
            dlg = getattr(webview, "FileDialog", None)
            folder_mode = dlg.FOLDER if dlg else webview.FOLDER_DIALOG
            res = win_obj.create_file_dialog(folder_mode)
            if res and len(res) > 0:
                return str(res[0])
            return ""

        def toggle_fullscreen(self) -> bool:
            win_obj = _win_holder.get("win")
            if not win_obj:
                return False
            win_obj.toggle_fullscreen()
            return True

    js_api = DesktopApi()
    win_w, win_h = 1440, 900
    win_x, win_y = None, None
    try:
        screens = webview.screens
        if screens:
            primary = screens[0]
            avail_w = max(1080, int(primary.width))
            avail_h = max(680, int(primary.height) - 48)
            win_w = min(1440, max(1080, int(avail_w * 0.90)))
            win_h = min(900, max(680, int(avail_h * 0.92)))
            win_x = int(primary.x) + max(0, (int(primary.width) - win_w) // 2)
            win_y = int(primary.y) + max(0, (avail_h - win_h) // 2)
    except Exception:
        pass

    win = webview.create_window(
        title="PaperStudio — 双语论文精读与知识串联工作台",
        url=f"{url}/?v={int(time.time())}",
        width=win_w,
        height=win_h,
        x=win_x,
        y=win_y,
        min_size=(min(1080, win_w), min(680, win_h)),
        text_select=True,
        js_api=js_api,
    )
    _win_holder["win"] = win
    webview.start(gui="edgechromium", icon=str(APP_DIR / "assets" / "PaperStudio.ico"),private_mode=False,storage_path=str(DATA_DIR / "WebView"))
    server.should_exit = True


if __name__ == "__main__":
    multiprocessing.freeze_support()
    try:
        main()
    except Exception as error:
        logging.exception("启动失败")
        if sys.platform == "win32":
            ctypes.windll.user32.MessageBoxW(None, f"PaperStudio 无法启动，请确认已安装 Microsoft Edge WebView2。\n{error}", "PaperStudio", 16)
        raise SystemExit(1)
