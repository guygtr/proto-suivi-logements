import * as cfg from "./config.js";
import { configGithubPrete, creerClientGithub, fusionnerStatuts } from "./sync.js";

const CLE_JETON = "suivi-logements-jeton";
const CLE_PRENOM = "suivi-logements-prenom";
const CLE_STATUTS = "suivi-logements-achats-statuts";

export const STATUTS_ACHATS = [
  { code: "a_acheter", libelle: "À acheter" },
  { code: "possede_deja", libelle: "Possède déjà" },
  { code: "achete", libelle: "Acheté" },
  { code: "recu_en_cadeau", libelle: "Reçu en cadeau" },
  { code: "pas_necessaire", libelle: "Pas nécessaire" },
];

const PIECE_LIBELLES = {
  cuisine: "Cuisine",
  salle_de_bain: "Salle de bain",
  chambre: "Chambre",
  salon: "Salon",
  entretien: "Entretien",
  buanderie: "Buanderie",
  bureau: "Bureau",
  general_securite: "Général / sécurité",
};

const PRIORITE_LIBELLES = {
  essentiel: "Essentiel",
  utile: "Utile",
  optionnel: "Optionnel",
};

export const etatAchats = {
  donnees: null,
  source: "exemple",
  statuts: {},
  filtrePiece: "tous",
  filtreStatut: "tous",
  erreurAcces: null,
};

const $ = (id) => document.getElementById(id);

function echap(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function urlSur(u) {
  try {
    const x = new URL(u);
    if (x.protocol === "http:" || x.protocol === "https:") return x.href;
  } catch {
    /* ignore */
  }
  return "";
}

function jeton() {
  return (localStorage.getItem(CLE_JETON) || "").trim();
}

function prenom() {
  return (localStorage.getItem(CLE_PRENOM) || "").trim();
}

function modeSync() {
  return configGithubPrete(cfg) && Boolean(jeton());
}

function formaterArgent(n) {
  if (n == null || Number.isNaN(Number(n))) return "Non indiqué";
  return `${Number(n).toLocaleString("fr-CA")} $`;
}

function maintenantISO() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).formatToParts(d);
  const get = (t) => (parts.find((p) => p.type === t) || {}).value;
  const offset = (get("timeZoneName") || "GMT-05:00").replace("GMT", "");
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${offset}`;
}

function client() {
  return creerClientGithub({
    owner: cfg.GITHUB_OWNER.trim(),
    repo: cfg.GITHUB_REPO.trim(),
    branch: cfg.GITHUB_BRANCH || "main",
    jeton: jeton(),
  });
}

export function chargerStatutsAchatsLocaux() {
  try {
    const brut = localStorage.getItem(CLE_STATUTS);
    const obj = brut ? JSON.parse(brut) : {};
    etatAchats.statuts = obj && typeof obj === "object" ? obj : {};
  } catch {
    etatAchats.statuts = {};
  }
}

function sauverStatutsLocaux() {
  localStorage.setItem(CLE_STATUTS, JSON.stringify(etatAchats.statuts));
}

function fiche(article) {
  const f = etatAchats.statuts[article.id];
  const defaut = article.statut || "a_acheter";
  if (!f || typeof f !== "object") return { statut: defaut, maj: null, par: "" };
  return { statut: f.statut || defaut, maj: f.maj || null, par: f.par || "" };
}

function libellePiece(code) {
  return PIECE_LIBELLES[code] || code;
}

export async function chargerAchats() {
  if (modeSync()) {
    try {
      const { existe, data } = await client().lire(cfg.ACHATS_PATH, { erreurSiAbsent: true });
      if (existe && data && Array.isArray(data.articles)) {
        etatAchats.donnees = data;
        etatAchats.source = "github";
        etatAchats.erreurAcces = null;
        return etatAchats;
      }
    } catch (err) {
      etatAchats.erreurAcces = err;
      console.warn("Chargement des achats depuis GitHub impossible, exemples utilisés.", err);
    }
  }
  const res = await fetch(cfg.ACHATS_LOCAL, { cache: "no-store" });
  if (!res.ok) throw new Error(`Impossible de lire ${cfg.ACHATS_LOCAL} (${res.status})`);
  etatAchats.donnees = await res.json();
  etatAchats.source = "exemple";
  return etatAchats;
}

export async function synchroniserAchatsDepuisGithub() {
  if (!modeSync()) return;
  const { existe, data } = await client().lire(cfg.ACHATS_STATUTS_PATH);
  etatAchats.statuts = fusionnerStatuts(etatAchats.statuts, existe ? data : {});
  sauverStatutsLocaux();
}

export function reinitialiserErreurAccesAchats() {
  etatAchats.erreurAcces = null;
}

async function pousser() {
  if (!modeSync()) return;
  const qui = prenom() || "quelqu’un";
  const { data } = await client().sauverStatuts(
    cfg.ACHATS_STATUTS_PATH,
    etatAchats.statuts,
    `Statuts achats — ${qui}`
  );
  etatAchats.statuts = data;
  sauverStatutsLocaux();
}

async function enregistrer(id, statut) {
  etatAchats.statuts[id] = { statut, maj: maintenantISO(), par: prenom() };
  sauverStatutsLocaux();
  rendreAchats();
  try {
    await pousser();
  } catch (err) {
    console.warn(err);
  }
}

function articlesFiltres() {
  const tous = (etatAchats.donnees && etatAchats.donnees.articles) || [];
  return tous.filter((a) => {
    if (etatAchats.filtrePiece !== "tous" && a.piece !== etatAchats.filtrePiece) return false;
    if (etatAchats.filtreStatut !== "tous" && fiche(a).statut !== etatAchats.filtreStatut) return false;
    return true;
  });
}

function htmlCarte(a) {
  const st = fiche(a);
  const options = STATUTS_ACHATS.map(
    (s) => `<option value="${echap(s.code)}"${s.code === st.statut ? " selected" : ""}>${echap(s.libelle)}</option>`
  ).join("");
  const sansPrix = a.prix_moyen_cad == null;
  const prixHtml = sansPrix
    ? `<p class="prix-achat"><span class="badge badge--verifier">Prix à vérifier</span></p>`
    : `<p class="loyer">${echap(formaterArgent(a.prix_moyen_cad))}<span class="loyer__type"> · qté ${echap(a.quantite)}</span></p>`;
  const sources = Array.isArray(a.sources) ? a.sources : [];
  const liens = sources
    .map((s) => {
      const href = urlSur(s.url);
      const nom = s.magasin || "Source";
      const prix = s.prix_cad != null ? ` (${formaterArgent(s.prix_cad)})` : "";
      return href
        ? `<a class="btn-lien" href="${echap(href)}" target="_blank" rel="noopener">${echap(nom)}${echap(prix)}</a>`
        : `<span class="muted">${echap(nom)}</span>`;
    })
    .join("");
  const priorite = PRIORITE_LIBELLES[a.priorite] || a.priorite;
  const prixSommaire = sansPrix
    ? `<span class="badge badge--verifier">Prix à vérifier</span>`
    : echap(formaterArgent(a.prix_moyen_cad));
  return `<article class="carte" data-achat-id="${echap(a.id)}">
    <div class="carte__ligne">
    <details class="pliable pliable--carte">
      <summary class="carte__sommaire">
        <div class="carte__titre">
          <h3>${echap(a.nom)}</h3>
          <p class="loyer loyer--sommaire">${prixSommaire}</p>
        </div>
      </summary>
      <div class="carte__detail">
        <p class="quartier">${echap(libellePiece(a.piece))} · qté ${echap(a.quantite)}</p>
        <div class="badges">
          <span class="badge">${echap(priorite)}</span>
          ${sansPrix ? `<span class="badge badge--verifier">Prix à vérifier</span>` : ""}
        </div>
        ${prixHtml}
        ${a.notes ? `<p class="notes-achat">${echap(a.notes)}</p>` : ""}
        <p class="liens">${liens || `<span class="muted">Aucune source pour l’instant</span>`}</p>
      </div>
    </details>
      <div class="carte__actions">
        <label class="sr-only" for="achat-statut-${echap(a.id)}">Statut</label>
        <select id="achat-statut-${echap(a.id)}" class="select-statut" data-action="achat-statut">${options}</select>
      </div>
    </div>
  </article>`;
}

export function rendreAchats() {
  if (!etatAchats.donnees) return;
  const pieces = etatAchats.donnees.pieces || [...new Set((etatAchats.donnees.articles || []).map((a) => a.piece))];
  const barPiece = $("filtres-achats-pieces");
  const boutonsPiece = [{ code: "tous", libelle: "Toutes les pièces" }, ...pieces.map((p) => ({ code: p, libelle: libellePiece(p) }))];
  barPiece.innerHTML = boutonsPiece
    .map(
      (b) => `<button type="button" class="filtre" data-filtre-piece="${echap(b.code)}" aria-pressed="${
        etatAchats.filtrePiece === b.code ? "true" : "false"
      }">${echap(b.libelle)}</button>`
    )
    .join("");
  const barStatut = $("filtres-achats-statuts");
  const boutonsStatut = [{ code: "tous", libelle: "Tous les statuts" }, ...STATUTS_ACHATS];
  barStatut.innerHTML = boutonsStatut
    .map(
      (b) => `<button type="button" class="filtre" data-filtre-achat="${echap(b.code)}" aria-pressed="${
        etatAchats.filtreStatut === b.code ? "true" : "false"
      }">${echap(b.libelle)}</button>`
    )
    .join("");

  const visibles = articlesFiltres();
  let somme = 0;
  let sans = 0;
  for (const a of visibles) {
    if (a.prix_moyen_cad == null) sans += 1;
    else somme += Number(a.prix_moyen_cad) * Number(a.quantite || 0);
  }
  $("total-achats").textContent = `Total : ${formaterArgent(somme)} (${sans} article${sans > 1 ? "s" : ""} sans prix)`;

  const liste = $("liste-achats");
  const ouverts = liste
    ? [...liste.querySelectorAll("details[open]")].map((d) => d.closest("[data-achat-id]")?.getAttribute("data-achat-id")).filter(Boolean)
    : [];
  const actif = document.activeElement && document.activeElement.id;
  if (!visibles.length) {
    liste.innerHTML = `<p class="vide">Aucun article pour ce filtre.</p>`;
    return;
  }
  liste.innerHTML = visibles.map(htmlCarte).join("");
  for (const id of ouverts) {
    const carte = liste.querySelector(`[data-achat-id="${CSS.escape(id)}"]`);
    const det = carte && carte.querySelector("details");
    if (det) det.open = true;
  }
  if (actif) {
    const el = document.getElementById(actif);
    if (el) el.focus();
  }
}

export function lierAchats({ toast }) {
  $("filtres-achats-pieces").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-filtre-piece]");
    if (!btn) return;
    etatAchats.filtrePiece = btn.getAttribute("data-filtre-piece");
    rendreAchats();
  });
  $("filtres-achats-statuts").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-filtre-achat]");
    if (!btn) return;
    etatAchats.filtreStatut = btn.getAttribute("data-filtre-achat");
    rendreAchats();
  });
  $("liste-achats").addEventListener("change", async (ev) => {
    const sel = ev.target.closest("[data-action='achat-statut']");
    if (!sel) return;
    const carte = sel.closest("[data-achat-id]");
    if (!carte) return;
    await enregistrer(carte.getAttribute("data-achat-id"), sel.value);
    if (toast) toast("Statut d’achat enregistré.");
  });
}
