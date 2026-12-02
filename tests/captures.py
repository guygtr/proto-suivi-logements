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
PUBLIE = RACINE / "captures-publie"
SORTIE.mkdir(exist_ok=True)
PUBLIE.mkdir(exist_ok=True)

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
    page.wait_for_selector("#select-recherche", timeout=15000)
    page.wait_for_selector("#liste .carte", timeout=15000)
    page.wait_for_selector("#recherche-en-force h2", timeout=15000)


def remonter(page):
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(150)


def capturer_publie(page, nom, full_page=False, remonter_haut=True):
    if remonter_haut:
        remonter(page)
    page.screenshot(path=str(PUBLIE / nom), full_page=full_page)
    page.screenshot(path=str(SORTIE / nom), full_page=full_page)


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
            capturer_publie(page, "selecteur-recherche-bureau.png")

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

            sel = page.locator("#select-recherche")
            options = sel.locator("option")
            if options.count() < 3:
                erreurs.append("Le sélecteur n’offre pas Favoris plus au moins deux recherches.")
            if options.nth(0).get_attribute("value") != "favoris":
                erreurs.append("Favoris n’est pas la première option du sélecteur.")
            if sel.input_value() != "recherche-exemple-fictif":
                erreurs.append(f"La recherche par défaut devrait être celle en force, pas {sel.input_value()!r}.")
            if "Favoris (1)" not in options.nth(0).inner_text():
                erreurs.append("Le compteur de l’option Favoris n’a pas suivi l’ajout de l’étoile.")

            sel.select_option("recherche-exemple-anterieure")
            page.wait_for_timeout(300)
            titres_prec = [el.inner_text() for el in page.locator("#liste .carte h3").all()]
            if len(titres_prec) != 2 or not any("4½" in x or "4 1/2" in x or "quatre" in x.lower() for x in titres_prec):
                erreurs.append(f"La recherche précédente devrait afficher 2 logements dont le 4½, pas {titres_prec!r}.")
            if page.locator("#recherche-en-force .badge-force").count() != 0:
                erreurs.append("Le badge « en force » ne devrait pas s’afficher sur l’autre recherche.")

            sel.select_option("favoris")
            page.wait_for_timeout(400)
            if "Favoris" not in page.locator("#recherche-en-force h2").inner_text():
                erreurs.append("Le bloc Favoris n’affiche pas le titre attendu.")
            cartes_fav = page.locator("#liste .carte")
            if cartes_fav.count() != 1:
                erreurs.append(f"Favoris devrait contenir exactement l’annonce étoilée, pas {cartes_fav.count()}.")
            else:
                prov = cartes_fav.first.locator(".provenance")
                if prov.count() < 1 or "Vu dans" not in prov.inner_text():
                    erreurs.append("La provenance de l’annonce est absente dans Favoris.")
                elif "Démo locale" not in prov.inner_text() or "précédente" not in prov.inner_text():
                    erreurs.append(f"La provenance devrait citer les deux recherches, pas {prov.inner_text()!r}.")
                capturer_publie(page, "favoris-bureau.png")
            if cartes_fav.count():
                cartes_fav.first.locator(".btn-favori").click()
            page.wait_for_timeout(400)
            if page.locator("#liste .carte").count() != 0:
                erreurs.append("Retirer l’étoile n’a pas enlevé l’annonce de Favoris.")
            vide = page.locator("#liste .vide").inner_text() if page.locator("#liste .vide").count() else ""
            if "Aucun favori" not in vide:
                erreurs.append(f"Le message vide des favoris est absent ({vide!r}).")
            if "Favoris (0)" not in page.locator("#select-recherche option").nth(0).inner_text():
                erreurs.append("Le compteur Favoris n’est pas revenu à 0 après le retrait de l’étoile.")

            sel.select_option("recherche-exemple-fictif")
            page.wait_for_timeout(300)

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
            capturer_publie(page_m, "selecteur-recherche-cell.png")
            carte_m = page_m.locator("#liste .carte").first
            carte_m.scroll_into_view_if_needed()
            page_m.wait_for_timeout(200)
            capturer_publie(page_m, "sommaires-lien-cell.png", remonter_haut=False)
            carte_m.locator(".btn-favori").click()
            page_m.wait_for_timeout(400)
            page_m.locator("#select-recherche").select_option("favoris")
            page_m.wait_for_timeout(400)
            if page_m.locator("#liste .carte").count() < 1:
                erreurs.append("Sur le cell, l’annonce étoilée n’apparaît pas dans Favoris.")
            else:
                capturer_publie(page_m, "favoris-cell.png")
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
    print("Captures publiées :", PUBLIE)
    for f in sorted(PUBLIE.glob("selecteur-recherche-*.png")) + sorted(PUBLIE.glob("favoris-*.png")) + sorted(PUBLIE.glob("sommaires-lien-cell.png")):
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
