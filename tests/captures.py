#!/usr/bin/env python3
"""Captures bureau + cell et vérif console. Serveur HTTP local."""
from __future__ import annotations

import http.server
import os
import socket
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

RACINE = Path(__file__).resolve().parents[1]
SORTIE = RACINE / "captures"
SORTIE.mkdir(exist_ok=True)

CONSOLE: list[str] = []


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def servir(port: int) -> socketserver.TCPServer:
    os.chdir(RACINE)

    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def notes_console(page):
    def on_msg(msg):
        if msg.type in {"error", "warning"}:
            CONSOLE.append(f"{msg.type}: {msg.text}")

    def on_page_error(err):
        CONSOLE.append(f"pageerror: {err}")

    page.on("console", on_msg)
    page.on("pageerror", on_page_error)


def attendre(page):
    page.wait_for_selector("#liste .carte", timeout=15000)
    page.wait_for_selector("#recherche-en-force .badge-force", timeout=15000)


def main():
    port = port_libre()
    httpd = servir(port)
    url = f"http://127.0.0.1:{port}/"
    erreurs = []

    with sync_playwright() as p:
        navigateur = p.chromium.launch(
            headless=True,
            executable_path="/usr/bin/google-chrome",
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        try:
            # Bureau
            contexte = navigateur.new_context(
                viewport={"width": 1280, "height": 800},
                locale="fr-CA",
            )
            page = contexte.new_page()
            notes_console(page)
            page.goto(url, wait_until="networkidle")
            attendre(page)
            page.screenshot(path=str(SORTIE / "liste-en-force-bureau.png"), full_page=False)
            page.screenshot(path=str(SORTIE / "liste-en-force-bureau-pleine.png"), full_page=True)

            carte_verif = page.locator(".carte").filter(has=page.locator(".badge--verifier")).first
            carte_verif.scroll_into_view_if_needed()
            carte_verif.screenshot(path=str(SORTIE / "logement-a-verifier.png"))

            # Statut + favori sur la première carte
            premiere = page.locator("#liste .carte").first
            premiere.scroll_into_view_if_needed()
            det = premiere.locator("details")
            if det.get_attribute("open") is not None:
                erreurs.append("La première carte n’est pas repliée au départ.")
            lien_sommaire = premiere.locator("a[data-action='annonce-sommaire']")
            if lien_sommaire.count() < 1:
                erreurs.append("Le lien Annonce du sommaire est absent.")
            else:
                href = lien_sommaire.get_attribute("href") or ""
                if not href.startswith("http"):
                    erreurs.append("Le lien Annonce du sommaire n’a pas une URL http(s).")
                with page.expect_popup() as attente:
                    lien_sommaire.click()
                popup = attente.value
                popup.close()
                # Reprendre la carte (le DOM n’est pas recréé, mais on vérifie l’état).
                if det.get_attribute("open") is not None:
                    erreurs.append("Le clic sur le lien Annonce du sommaire a déplié la carte.")
            premiere.locator(".btn-favori").click()
            premiere.locator(".select-statut").select_option("a_visiter")
            page.wait_for_timeout(400)
            premiere.screenshot(path=str(SORTIE / "statut-favori.png"))
            if premiere.get_attribute("data-favori") != "1":
                erreurs.append("Le favori n’a pas été enregistré.")
            if premiere.get_attribute("data-statut") != "a_visiter":
                erreurs.append("Le statut « à visiter » n’a pas été enregistré.")

            page.locator('#filtres [data-filtre="a_visiter"]').click()
            page.wait_for_timeout(300)
            page.screenshot(path=str(SORTIE / "filtre-a-visiter-bureau.png"), full_page=False)
            n = page.locator("#liste .carte").count()
            if n < 1:
                erreurs.append("Le filtre « À visiter » n’affiche aucune carte.")

            page.locator("#btn-reglages").click()
            page.wait_for_selector("#dialog-reglages[open]")
            page.screenshot(path=str(SORTIE / "reglages.png"), full_page=False)
            page.locator("#btn-fermer-reglages").click()

            page.locator("#pied").scroll_into_view_if_needed()
            page.screenshot(path=str(SORTIE / "pied-de-page-bureau.png"), full_page=False)
            pied = page.locator("#pied .credit").inner_text()
            if "© GTR Technologies Inc. · Tous droits réservés." not in pied:
                erreurs.append("Pied de page : mention GTR Technologies absente.")
            if "Site réalisé par la GTR-Teams" not in pied:
                erreurs.append("Pied de page : mention GTR-Teams absente.")

            # Remettre le filtre pour le cell
            page.locator('#filtres [data-filtre="tous"]').click()
            contexte.close()

            # Cellulaire
            contexte_m = navigateur.new_context(
                viewport={"width": 390, "height": 844},
                is_mobile=True,
                has_touch=True,
                locale="fr-CA",
            )
            page_m = contexte_m.new_page()
            notes_console(page_m)
            page_m.goto(url, wait_until="networkidle")
            attendre(page_m)
            page_m.screenshot(path=str(SORTIE / "liste-en-force-cell.png"), full_page=False)
            page_m.screenshot(path=str(SORTIE / "liste-en-force-cell-pleine.png"), full_page=True)
            page_m.locator("#pied").scroll_into_view_if_needed()
            page_m.screenshot(path=str(SORTIE / "pied-de-page-cell.png"), full_page=False)
            contexte_m.close()
        finally:
            navigateur.close()
            httpd.shutdown()

    graves = [c for c in CONSOLE if c.startswith("error:") or c.startswith("pageerror:")]
    # Ignorer un éventuel 404 de favicon
    graves = [g for g in graves if "favicon" not in g.lower()]
    print("Captures :", SORTIE)
    for f in sorted(SORTIE.glob("*.png")):
        print(" -", f.name, f.stat().st_size, "octets")
    if CONSOLE:
        print("Console :")
        for c in CONSOLE:
            print(" -", c)
    if graves:
        erreurs.extend(graves)
    if erreurs:
        print("ÉCHECS :")
        for e in erreurs:
            print(" -", e)
        raise SystemExit(1)
    print("OK : captures et console sans erreur.")


if __name__ == "__main__":
    main()
