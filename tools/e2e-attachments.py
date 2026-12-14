#!/usr/bin/env python3
"""End-to-end Playwright check for WCAA photo + PDF attachments (Events + Home Announcement).
Starts tools/e2e-server.mjs locally, drives /admin/ in headless Chrome, verifies uploads, preview,
save payload, and removal, and saves verification screenshots if WCAA_SHOT_DIR is set.
"""
import json, os, struct, subprocess, sys, tempfile, time, urllib.request, zlib
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = os.environ.get("WCAA_SHOT_DIR", "")
PORT = 8809
BASE = f"http://127.0.0.1:{PORT}"


def make_png(path: str, w: int = 360, h: int = 240):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            # WCAA blue + gold banner band so screenshot visually pops
            if 95 <= y <= 145:
                raw.extend((191, 154, 74))
            else:
                raw.extend((14, 87, 160))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


def make_pdf(path: str):
    pdf = (
        b"%PDF-1.4\n"
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] >> endobj\n"
        b"xref\n0 4\n0000000000 65535 f \n"
        b"trailer << /Root 1 0 R /Size 4 >>\nstartxref\n190\n%%EOF\n"
    )
    with open(path, "wb") as f:
        f.write(pdf)


def get_json(url: str):
    with urllib.request.urlopen(url) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    tmp = tempfile.mkdtemp(prefix="wcaa-att-")
    png_path = os.path.join(tmp, "spring-flyer.png")
    pdf_path = os.path.join(tmp, "spring-agenda.pdf")
    make_png(png_path)
    make_pdf(pdf_path)

    srv = subprocess.Popen(["node", os.path.join(ROOT, "tools/e2e-server.mjs"), str(PORT)], cwd=ROOT)
    for _ in range(40):
        try:
            get_json(f"{BASE}/__state")
            break
        except Exception:
            time.sleep(0.1)
    else:
        srv.terminate()
        raise SystemExit("e2e-server failed to start")

    errors = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
            ctx = browser.new_context(viewport={"width": 1440, "height": 960})
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            def on_console(m):
                if m.type == "error":
                    url = m.location.get("url", "") if isinstance(m.location, dict) else ""
                    # e2e-server intentionally returns 500 on /api/content (forces fallback to content/*.json) and 404 on /favicon.ico
                    if "/api/content" in url or "/favicon.ico" in url:
                        return
                    errors.append(f"console.{m.type}: {m.text} ({url})")
            page.on("console", on_console)

            page.goto(f"{BASE}/admin/", wait_until="networkidle")
            page.wait_for_selector("#page-select")

            # --- 1. Home page Announcement banner photo + PDF ---
            frame = page.frame_locator("#preview")
            frame.locator("[data-open-block]").first.click()
            page.wait_for_selector("#drawer:not([hidden])")
            assert page.locator("#drawer-title").inner_text() == "Announcement"
            # Upload photo + PDF on announcement
            page.locator("#drawer-body .field", has_text="Photo").locator("input[type=file]").set_input_files(png_path)
            page.wait_for_function("() => document.querySelector('#drawer-body input[placeholder*=\"photo\"]')?.value.startsWith('uploads/site/')")
            page.locator("#drawer-body .field", has_text="PDF attachment").locator("input[type=file]").set_input_files(pdf_path)
            page.wait_for_function("() => document.querySelector('#drawer-body input[placeholder*=\"PDF\"]')?.value.startsWith('uploads/docs/')")
            page.locator("#drawer-body .field", has_text="PDF link text").locator("input").fill("Download Chapter Notice")
            page.wait_for_timeout(450)
            assert frame.locator(".wcaa-ann__media img").count() == 1, "announcement photo missing in preview"
            assert frame.locator(".wcaa-ann__actions .wcaa-ev__pdf").inner_text().strip().endswith("Download Chapter Notice")
            if SHOT_DIR:
                os.makedirs(SHOT_DIR, exist_ok=True)
                page.screenshot(path=os.path.join(SHOT_DIR, "02_admin_announcement_photo_pdf.png"))

            # --- 2. Events page photo + PDF ---
            page.select_option("#page-select", label="Events")
            page.wait_for_timeout(400)
            frame.locator(".wcaa-edit-details:not(.wcaa-edit-details--hero)").first.click()
            page.wait_for_selector("#drawer:not([hidden])")
            assert page.locator("#drawer-title").inner_text() == "Event details"

            page.locator("#drawer-body .field", has_text="Event picture").locator("input[type=file]").set_input_files(png_path)
            page.wait_for_function("() => document.querySelector('#drawer-body input[placeholder*=\"photo\"]')?.value.startsWith('uploads/site/')")
            page.locator("#drawer-body .field", has_text="PDF attachment").locator("input[type=file]").set_input_files(pdf_path)
            page.wait_for_function("() => document.querySelector('#drawer-body input[placeholder*=\"PDF\"]')?.value.startsWith('uploads/docs/')")
            page.locator("#drawer-body .field", has_text="PDF link text").locator("input").fill("Download Flyer & Agenda")
            page.wait_for_timeout(450)

            assert frame.locator(".wcaa-ev__media img").count() >= 1, "event photo missing in preview"
            assert frame.locator(".wcaa-ev__actions .wcaa-ev__pdf").first.inner_text().strip().endswith("Download Flyer & Agenda")

            if SHOT_DIR:
                os.makedirs(SHOT_DIR, exist_ok=True)
                page.screenshot(path=os.path.join(SHOT_DIR, "01_admin_editor_photo_pdf.png"))

            # Verify Save sends both announcement & event photo+pdf
            page.locator("#save").click()
            page.wait_for_function("() => !document.querySelector('#save').disabled === false")
            page.wait_for_timeout(300)

            state = get_json(f"{BASE}/__state")
            assert len(state["saves"]) == 1, f"expected 1 save, got {len(state['saves'])}"
            saved_pages = state["saves"][0]["content"]["pages"]
            saved_ann = saved_pages[0]["sections"][0]["blocks"][0]
            saved_ev = saved_pages[2]["sections"][0]["blocks"][1]["items"][0]
            assert saved_ann["image"].startswith("uploads/site/"), saved_ann
            assert saved_ann["pdf"].startswith("uploads/docs/"), saved_ann
            assert saved_ann["pdfLabel"] == "Download Chapter Notice"
            assert saved_ev["image"].startswith("uploads/site/"), saved_ev
            assert saved_ev["pdf"].startswith("uploads/docs/"), saved_ev
            assert saved_ev["pdfLabel"] == "Download Flyer & Agenda"

            # Verify Remove photo & Remove PDF buttons work
            page.locator("#drawer-body button", has_text="Remove photo").click()
            page.locator("#drawer-body button", has_text="Remove PDF").click()
            page.wait_for_timeout(350)
            assert page.locator("#drawer-body input[placeholder*='photo']").input_value() == ""
            assert page.locator("#drawer-body input[placeholder*='PDF']").input_value() == ""

            browser.close()
    finally:
        srv.terminate()
        srv.wait(timeout=5)

    assert not errors, f"browser errors: {errors}"
    print("E2E attachments (Events + Home Announcement photo & PDF): ALL PASS")


if __name__ == "__main__":
    main()
