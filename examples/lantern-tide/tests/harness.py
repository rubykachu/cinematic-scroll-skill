"""Shared helpers: serve the built demo, launch Chromium with software GL, drive real wheel input."""
import atexit
import glob
import os
import subprocess
import time
import urllib.request
from contextlib import contextmanager

from playwright.sync_api import sync_playwright

DEMO_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PORT = int(os.environ.get("DEMO_PORT", "4173"))
URL = os.environ.get("DEMO_URL", f"http://localhost:{PORT}/")
VIEWPORT = {"width": 1512, "height": 798}
GL_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def _node_env():
    env = dict(os.environ)
    nvm_bin = sorted(glob.glob(os.path.expanduser("~/.nvm/versions/node/*/bin")))
    if nvm_bin:
        env["PATH"] = nvm_bin[-1] + os.pathsep + env["PATH"]
    return env


def _reachable(url):
    try:
        urllib.request.urlopen(url, timeout=1).read(1)
        return True
    except Exception:
        return False


_server = {"url": None, "proc": None}


def served():
    """Build the demo and serve it with `vite preview` once per process; reuse a server already answering on URL."""
    if _server["url"]:
        return _server["url"]
    if os.environ.get("DEMO_URL") or _reachable(URL):
        _server["url"] = URL
        return URL
    env = _node_env()
    subprocess.run(["npx", "vite", "build"], cwd=DEMO_DIR, env=env, check=True, capture_output=True)
    proc = subprocess.Popen(["npx", "vite", "preview", "--port", str(PORT), "--strictPort"], cwd=DEMO_DIR, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    atexit.register(proc.terminate)
    for _ in range(60):
        if _reachable(URL):
            break
        time.sleep(0.25)
    _server.update(url=URL, proc=proc)
    return URL


def launch(pw):
    """Playwright's own Chromium when installed; otherwise any headless shell found in the browser cache."""
    try:
        return pw.chromium.launch(args=GL_ARGS)
    except Exception:
        cache = glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell")) \
            + glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell"))
        if not cache:
            raise
        return pw.chromium.launch(executable_path=sorted(cache)[-1], args=GL_ARGS)


@contextmanager
def session(query="", **context_options):
    """Yield (page, requests, errors) for a fresh browser context (empty storage)."""
    url = served()
    with sync_playwright() as pw:
        browser = launch(pw)
        context = browser.new_context(viewport=VIEWPORT, **context_options)
        page = context.new_page()
        requests, errors = [], []
        page.on("request", lambda r: requests.append(r.url))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(url + query)
        page.wait_for_function("document.documentElement.dataset.assets === 'ready'", timeout=30000)
        try:
            yield page, requests, errors
        finally:
            context.close()
            browser.close()


def enter(page):
    """Click the gate and wait until the intro push has finished."""
    page.mouse.move(756, 475)
    page.click("#gate-button")
    page.wait_for_function("__story.p > 0.059", timeout=10000)
    page.wait_for_function("__story.audio.sfxLoaded", timeout=60000)     # every one-shot is decoded before a test uses it
    settle(page)


def settle(page, frames=40, timeout=20000):
    page.wait_for_function(f"__story.settledFrames > {frames}", timeout=timeout)


def goto_p(page, target):
    """Reach progress `target` with a real wheel event of the needed distance, then wait for rest."""
    delta = target * page.evaluate("__story.max") - page.evaluate("__story.y")
    page.mouse.wheel(0, delta)
    page.wait_for_timeout(200)
    settle(page)
    return delta


RECORD_JS = """() => {
  window.__rec = [];
  const tick = () => { const s = __story;
    __rec.push({t: performance.now(), vs: s.vs, fov: s.fov, wv: s.audio.whooshVolume, wr: s.audio.whooshRate,
                p: s.p, wo: s.whiteout.opacity, hv: s.hold.value, ro: s.hold.ringOffset, ph: s.hold.phase});
    window.__raf = requestAnimationFrame(tick); };
  tick();
}"""


def record_start(page):
    page.evaluate(RECORD_JS)


def record_stop(page):
    return page.evaluate("() => { cancelAnimationFrame(window.__raf); return window.__rec; }")


def ticks(page, count, delay_ms, dy=100):
    for _ in range(count):
        page.mouse.wheel(0, dy)
        page.wait_for_timeout(delay_ms)
