#!/usr/bin/env python3
"""Test navigateur (Playwright) du jeton par fragment, avec un FAUX jeton bidon.

Usage : python3 tests/test-qr-navigateur.py [URL_DU_SITE] [DOSSIER_CAPTURES]
Sans URL, le site est servi en local. Les appels à api.github.com sont interceptés (401).
"""
from __future__ import annotations

import http.server
import os
import socket
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

RACINE = Path(__file__).resolve().parents[1]
FAUX = "github_pat_" + "TEST_BIDON_" * 4
CLE = "suivi-logements-jeton"


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def servir(port):
    os.chdir(RACINE)

    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", port), H)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else None
    sortie = Path(sys.argv[2]) if len(sys.argv) > 2 else RACINE / "captures"
    sortie.mkdir(exist_ok=True)
    httpd = None
    if not url:
        port = port_libre()
        httpd = servir(port)
        url = f"http://127.0.0.1:{port}/"
    if not url.endswith("/"):
        url += "/"
    erreurs = []
    tailles = {
        "bureau": dict(viewport={"width": 1280, "height": 800}),
        "cell": dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True),
    }
    with sync_playwright() as p:
        nav = p.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-dev-shm-usage"])
        try:
            for nom, opts in tailles.items():
                for cas, fragment in (("valide", "#jeton=" + FAUX), ("token", "#token=" + FAUX), ("invalide", "#jeton=pas-un-vrai-jeton")):
                    ctx = nav.new_context(locale="fr-CA", **opts)
                    ctx.route("**/api.github.com/**", lambda r: r.fulfill(status=401, content_type="application/json", body='{"message":"Bad credentials"}'))
                    page = ctx.new_page()
                    journal = []
                    page.on("console", lambda m: journal.append(m.text))
                    page.on("pageerror", lambda e: journal.append(str(e)))
                    page.goto(url + fragment, wait_until="networkidle")
                    page.wait_for_timeout(600)
                    etiquette = f"{nom}/{cas}"
                    if page.evaluate("location.hash") != "":
                        erreurs.append(f"{etiquette} : fragment non effacé")
                    if FAUX in page.url or "jeton=" in page.url:
                        erreurs.append(f"{etiquette} : jeton encore dans l’adresse")
                    stocke = page.evaluate(f"localStorage.getItem('{CLE}')")
                    msg = page.locator("#avis-jeton").inner_text() if page.locator("#avis-jeton").is_visible() else ""
                    if cas in ("valide", "token"):
                        if stocke != FAUX:
                            erreurs.append(f"{etiquette} : jeton absent de localStorage")
                        if "Jeton enregistré sur cet appareil" not in msg:
                            erreurs.append(f"{etiquette} : message de confirmation absent ({msg!r})")
                    else:
                        if stocke:
                            erreurs.append(f"{etiquette} : un jeton invalide a été enregistré")
                        if "invalide" not in msg.lower():
                            erreurs.append(f"{etiquette} : message d’erreur absent ({msg!r})")
                    if any(FAUX in ligne for ligne in journal):
                        erreurs.append(f"{etiquette} : jeton écrit dans la console")
                    if cas == "valide":
                        page.screenshot(path=str(sortie / f"jeton-qr-{nom}-enregistre.png"))
                        page.locator("#pied").scroll_into_view_if_needed()
                        if "Site réalisé par la GTR-Teams" not in page.locator("#pied .credit").inner_text():
                            erreurs.append(f"{etiquette} : pied de page absent")
                    if cas == "invalide":
                        page.screenshot(path=str(sortie / f"jeton-qr-{nom}-invalide.png"))
                    print(f"{etiquette}: fragment effacé={page.evaluate('location.hash')=='' }, jeton stocké={bool(stocke)}, message={msg!r}")
                    ctx.close()
        finally:
            nav.close()
            if httpd:
                httpd.shutdown()
    if erreurs:
        print("ÉCHECS :")
        for e in erreurs:
            print(" -", e)
        raise SystemExit(1)
    print("OK : tous les cas passent.")


if __name__ == "__main__":
    main()
