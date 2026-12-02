import * as cfg from "./config.js";
import { STATUTS_SUGGERES, configGithubPrete, creerClientGithub, fusionnerStatuts, messageErreurJeton } from "./sync.js";
import {
  chargerAchats,
  chargerStatutsAchatsLocaux,
  etatAchats,
  lierAchats,
  rendreAchats,
  reinitialiserErreurAccesAchats,
  synchroniserAchatsDepuisGithub,
} from "./achats.js";
import { traiterFragmentJeton } from "./jeton-qr.js";
import {
  ID_FAVORIS,
  chargerRechercheChoisie,
  sauverRechercheChoisie as memoriserRecherche,
  idsFavoris,
  idsLogementsSelection,
  recherchesOrigine,
  optionsSelecteur,
  libelleOption,
} from "./recherches.js";

const TZ = "America/Toronto";
const CLE_JETON = "suivi-logements-jeton";
const CLE_PRENOM = "suivi-logements-prenom";
const CLE_STATUTS = "suivi-logements-statuts";

const INCLUSION_LIBELLES = [
  ["chauffage", "Chauffage"],
  ["electricite", "Électricité"],
  ["eau", "Eau"],
  ["internet", "Internet"],
  ["electromenagers", "Électroménagers"],
];

const LAVEUSE_LIBELLES = {
  dans_le_logement: "Dans le logement",
  entrees: "Entrées",
  buanderie_immeuble: "Buanderie d’immeuble",
};

const etat = {
  donnees: null,
  sourceDonnees: "local",
  statuts: {},
  filtre: "tous",
  tri: "recherche",
  toastMinuteur: null,
  erreurAcces: null,
  rechercheId: null,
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

function jetonPresent() {
  return Boolean((localStorage.getItem(CLE_JETON) || "").trim());
}

function prenomActuel() {
  return (localStorage.getItem(CLE_PRENOM) || "").trim();
}

function modeSyncPossible() {
  return configGithubPrete(cfg) && jetonPresent();
}

function formaterDate(valeur, avecHeure = false) {
  if (!valeur) return "";
  const dateSeule = typeof valeur === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valeur);
  const d = dateSeule ? new Date(`${valeur}T12:00:00-05:00`) : new Date(valeur);
  if (Number.isNaN(d.getTime())) return String(valeur);
  const opts = { timeZone: TZ, day: "numeric", month: "long", year: "numeric" };
  if (avecHeure) {
    opts.hour = "numeric";
    opts.minute = "2-digit";
    opts.hourCycle = "h23";
  }
  return new Intl.DateTimeFormat("fr-CA", opts).format(d);
}

function formaterArgent(n) {
  if (n == null || Number.isNaN(Number(n))) return "Non indiqué";
  return `${Number(n).toLocaleString("fr-CA")} $`;
}

function formaterMinutes(n) {
  if (n == null || Number.isNaN(Number(n))) return "";
  const x = Number(n);
  const txt = Number.isInteger(x) ? String(x) : x.toFixed(1).replace(".", ",");
  return `${txt} min`;
}

function maintenantISO() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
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

function chargerStatutsLocaux() {
  try {
    const brut = localStorage.getItem(CLE_STATUTS);
    const obj = brut ? JSON.parse(brut) : {};
    etat.statuts = obj && typeof obj === "object" ? obj : {};
  } catch {
    etat.statuts = {};
  }
}

function sauverStatutsLocaux() {
  localStorage.setItem(CLE_STATUTS, JSON.stringify(etat.statuts));
}

function ficheStatut(id) {
  const f = etat.statuts[id];
  if (!f || typeof f !== "object") {
    return { statut: "nouveau", favori: false, maj: null, par: "" };
  }
  return {
    statut: f.statut || "nouveau",
    favori: Boolean(f.favori),
    maj: f.maj || null,
    par: f.par || "",
  };
}

function toast(msg, duree = 2800) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(etat.toastMinuteur);
  etat.toastMinuteur = setTimeout(() => {
    el.hidden = true;
  }, duree);
}

/** Avis visible (reste affiché ~10 s, clic pour fermer) après l’arrivée par code QR. */
function afficherAvisJeton(etatJeton) {
  const el = $("avis-jeton");
  if (!el || etatJeton === "aucun") return;
  const ok = etatJeton === "enregistre";
  el.textContent = ok
    ? "Jeton enregistré sur cet appareil"
    : "Jeton invalide : le code QR n’a pas été accepté. Rien n’a été enregistré.";
  el.classList.toggle("bandeau--ok", ok);
  el.classList.toggle("bandeau--local", !ok);
  el.hidden = false;
  el.addEventListener("click", () => { el.hidden = true; });
  setTimeout(() => { el.hidden = true; }, 10000);
}

function noterErreurAcces(err) {
  if (err && err.statut && !etat.erreurAcces) {
    etat.erreurAcces = err;
  }
}

function majBandeau() {
  const el = $("bandeau-sync");
  if (!el) return;
  const msgJeton = messageErreurJeton(etat.erreurAcces) || messageErreurJeton(etatAchats.erreurAcces);
  if (msgJeton) {
    el.className = "bandeau bandeau--local";
    el.textContent = msgJeton;
    return;
  }
  const depuisDepot = etat.sourceDonnees === "github" && etatAchats.source === "github" && modeSyncPossible();
  if (depuisDepot) {
    el.className = "bandeau bandeau--ok";
    el.textContent = "Annonces, achats et statuts chargés depuis le dépôt privé. Les statuts sont communs.";
    return;
  }
  el.className = "bandeau bandeau--local";
  if (!jetonPresent()) {
    el.textContent = "Mode local — non synchronisé. Les logements et les achats affichés sont des EXEMPLES FICTIFS. Pour voir les vraies listes et partager les statuts, ajoute un jeton dans Réglages.";
  } else {
    el.textContent = "Jeton présent, mais une partie des données n’a pas pu être chargée. Des EXEMPLES FICTIFS peuvent être affichés. Les changements de statut restent sur cet appareil.";
  }
}

async function chargerRecherches() {
  if (modeSyncPossible()) {
    try {
      const client = creerClientGithub({
        owner: cfg.GITHUB_OWNER.trim(),
        repo: cfg.GITHUB_REPO.trim(),
        branch: cfg.GITHUB_BRANCH || "main",
        jeton: localStorage.getItem(CLE_JETON),
      });
      const { existe, data } = await client.lire(cfg.RECHERCHES_PATH, { erreurSiAbsent: true });
      if (existe && data && Array.isArray(data.logements) && Array.isArray(data.recherches)) {
        etat.erreurAcces = null;
        return { data, source: "github" };
      }
    } catch (err) {
      noterErreurAcces(err);
      console.warn("Chargement des recherches depuis GitHub impossible, fichier local utilisé.", err);
    }
  }
  const res = await fetch(cfg.RECHERCHES_LOCAL, { cache: "no-store" });
  if (!res.ok) throw new Error(`Impossible de lire ${cfg.RECHERCHES_LOCAL} (${res.status})`);
  return { data: await res.json(), source: "exemple" };
}

async function synchroniserDepuisGithub() {
  if (!modeSyncPossible()) return;
  const client = creerClientGithub({
    owner: cfg.GITHUB_OWNER.trim(),
    repo: cfg.GITHUB_REPO.trim(),
    branch: cfg.GITHUB_BRANCH || "main",
    jeton: localStorage.getItem(CLE_JETON),
  });
  const { existe, data } = await client.lire(cfg.STATUTS_PATH);
  etat.statuts = fusionnerStatuts(etat.statuts, existe ? data : {});
  sauverStatutsLocaux();
}

async function pousserStatuts() {
  if (!modeSyncPossible()) return;
  const client = creerClientGithub({
    owner: cfg.GITHUB_OWNER.trim(),
    repo: cfg.GITHUB_REPO.trim(),
    branch: cfg.GITHUB_BRANCH || "main",
    jeton: localStorage.getItem(CLE_JETON),
  });
  const qui = prenomActuel() || "quelqu’un";
  const { data } = await client.sauverStatuts(
    cfg.STATUTS_PATH,
    etat.statuts,
    `Statuts logements — ${qui}`
  );
  etat.statuts = data;
  sauverStatutsLocaux();
}

async function enregistrerFiche(id, patch) {
  const actuel = ficheStatut(id);
  etat.statuts[id] = {
    statut: patch.statut != null ? patch.statut : actuel.statut,
    favori: patch.favori != null ? patch.favori : actuel.favori,
    maj: maintenantISO(),
    par: prenomActuel(),
  };
  sauverStatutsLocaux();
  rendreSelecteurRecherche();
  rendreBlocRecherche();
  rendreListe();
  try {
    await pousserStatuts();
  } catch (err) {
    console.warn(err);
    toast("Enregistré en local, synchro GitHub impossible.");
  }
}

function logementParId(id) {
  return (etat.donnees.logements || []).find((l) => l.id === id) || null;
}

function appliquerRechercheMemorisee() {
  etat.rechercheId = chargerRechercheChoisie(localStorage, etat.donnees);
}

function sauverRechercheChoisie() {
  memoriserRecherche(localStorage, etat.rechercheId);
}

function rechercheChoisie() {
  if (etat.rechercheId === ID_FAVORIS) return null;
  return (etat.donnees.recherches || []).find((r) => r.id === etat.rechercheId) || null;
}

function vueFavoris() {
  return etat.rechercheId === ID_FAVORIS;
}

function idsVue() {
  return idsLogementsSelection(etat.donnees, etat.statuts, etat.rechercheId);
}

function texteProvenance(logementId) {
  const recs = recherchesOrigine(etat.donnees, logementId);
  if (!recs.length) return "";
  const bits = recs.map((r) => {
    const titre = r.titre || r.id;
    const date = r.date ? formaterDate(r.date) : "";
    return date ? `${titre} (${date})` : titre;
  });
  return `Vu dans : ${bits.join(" · ")}`;
}

function recommandationsMap(recherche) {
  const map = new Map();
  for (const rec of recherche && Array.isArray(recherche.recommandations) ? recherche.recommandations : []) {
    if (rec && rec.logement_id) map.set(rec.logement_id, rec);
  }
  return map;
}

function notesListe(logement) {
  const n = logement.notes;
  if (!n) return [];
  return Array.isArray(n) ? n.filter(Boolean) : [String(n)];
}

function aVerifier(texte) {
  return /à vérifier/i.test(String(texte || ""));
}

function normaliserListes(listes) {
  if (!listes || typeof listes !== "object" || Array.isArray(listes)) return [];
  return Object.entries(listes).map(([cle, val]) => {
    if (Array.isArray(val)) {
      return { id: cle, titre: cle, logement_ids: val.filter((x) => typeof x === "string") };
    }
    if (val && typeof val === "object") {
      const ids = Array.isArray(val.logement_ids) ? val.logement_ids.filter((x) => typeof x === "string") : [];
      return {
        id: cle,
        titre: val.titre || val.nom || cle,
        logement_ids: ids,
        formatInconnu: !Array.isArray(val.logement_ids),
      };
    }
    return { id: cle, titre: String(cle), logement_ids: [], formatInconnu: true };
  });
}

function rendreCriteres(c) {
  if (!c) return "";
  const puces = [];
  if (c.loyer_max_cad != null) puces.push(`Loyer max. ${formaterArgent(c.loyer_max_cad)}`);
  if (Array.isArray(c.types) && c.types.length) puces.push(`Types : ${c.types.join(", ")}`);
  if (c.superficie_min_pi2_environ != null) puces.push(`Superficie min. env. ${c.superficie_min_pi2_environ} pi²`);
  if (c.marche_metro_max_minutes != null) puces.push(`Métro ≤ ${c.marche_metro_max_minutes} min à pied`);
  if (Array.isArray(c.quartiers_inclus) && c.quartiers_inclus.length) {
    puces.push(`Quartiers : ${c.quartiers_inclus.join(" · ")}`);
  }
  if (Array.isArray(c.quartiers_exclus) && c.quartiers_exclus.length) {
    puces.push(`Exclus : ${c.quartiers_exclus.join(" · ")}`);
  }
  if (c.destination_bureau) puces.push(`Bureau : ${c.destination_bureau}`);
  if (c.laveuse_secheuse) puces.push(`Laveuse-sécheuse : ${c.laveuse_secheuse}`);
  if (Array.isArray(c.sources) && c.sources.length) puces.push(`Sources : ${c.sources.join(", ")}`);
  if (Array.isArray(c.exclusions_sources) && c.exclusions_sources.length) {
    puces.push(`Sources non utilisées : ${c.exclusions_sources.join(" ")}`);
  }
  if (!puces.length && !(Array.isArray(c.notes) && c.notes.length)) return "";
  let html = `<ul class="criteres">${puces.map((p) => `<li>${echap(p)}</li>`).join("")}</ul>`;
  if (Array.isArray(c.notes) && c.notes.length) {
    html += `<div class="notes-criteres">${c.notes.map((n) => `<p>${echap(n)}</p>`).join("")}</div>`;
  }
  return `<details class="pliable pliable--criteres"><summary>Critères de recherche</summary>${html}</details>`;
}

function rendreSelecteurRecherche() {
  const sel = $("select-recherche");
  if (!sel) return;
  const options = optionsSelecteur(etat.donnees, etat.statuts)
    .map((opt) => `<option value="${echap(opt.id)}">${echap(libelleOption(opt, formaterDate))}</option>`);
  sel.innerHTML = options.join("");
  const valeur = etat.rechercheId || (rechercheChoisie() && rechercheChoisie().id) || ID_FAVORIS;
  if ([...sel.options].some((o) => o.value === valeur)) sel.value = valeur;
}

function rendreBlocRecherche() {
  const bloc = $("recherche-en-force");
  if (!bloc) return;
  if (vueFavoris()) {
    const n = idsFavoris(etat.donnees, etat.statuts).length;
    bloc.hidden = false;
    bloc.className = "bloc bloc--favoris";
    bloc.setAttribute("aria-label", "Favoris");
    bloc.innerHTML = `
      <p class="badge-favoris">Liste générale</p>
      <h2>Favoris</h2>
      <p class="meta-recherche">${n} annonce${n > 1 ? "s" : ""} étoilée${n > 1 ? "s" : ""}, toutes recherches confondues.</p>
    `;
    return;
  }
  const rec = rechercheChoisie();
  if (!rec) {
    bloc.hidden = true;
    bloc.innerHTML = "";
    return;
  }
  const enForce = ((etat.donnees.en_force || {}).recherche_id === rec.id);
  bloc.hidden = false;
  bloc.className = enForce ? "bloc bloc--force" : "bloc";
  bloc.setAttribute("aria-label", rec.titre || "Recherche choisie");
  const n = (rec.logement_ids || []).length;
  const reco = Array.isArray(rec.recommandations) ? rec.recommandations : [];
  const recoHtml = reco.length
    ? `<div class="recommandations">
        <h3>Choix proposés pour cette recherche</h3>
        <ol>${reco
          .slice()
          .sort((a, b) => (a.rang ?? 99) - (b.rang ?? 99))
          .map((r) => {
            const loge = logementParId(r.logement_id);
            const titre = loge ? loge.titre || loge.adresse || r.logement_id : r.logement_id;
            return `<li>
              <a href="#logement-${echap(r.logement_id)}">${echap(titre)}</a>
              ${r.raison ? `<p class="raison">${echap(r.raison)}</p>` : ""}
            </li>`;
          })
          .join("")}</ol>
      </div>`
    : "";
  const bloquees = Array.isArray(rec.sources_consultees_sans_resultat_ou_bloquees)
    ? rec.sources_consultees_sans_resultat_ou_bloquees
    : [];
  bloc.innerHTML = `
    ${enForce ? `<p class="badge-force">Recherche en force</p>` : ""}
    <h2>${echap(rec.titre || rec.id)}</h2>
    <p class="meta-recherche">
      ${echap(formaterDate(rec.date))}
      ${rec.verifiee_le ? ` · Vérifiée le ${echap(formaterDate(rec.verifiee_le, true))} (heure de Toronto)` : ""}
      · ${n} logement${n > 1 ? "s" : ""}
    </p>
    ${rendreCriteres(rec.criteres)}
    ${recoHtml}
    ${
      bloquees.length
        ? `<details class="sources-bloquees"><summary>Sources sans résultat ou non utilisées</summary><ul>${bloquees
            .map((s) => `<li>${echap(s)}</li>`)
            .join("")}</ul></details>`
        : ""
    }
  `;
}

function rendreListes() {
  const bloc = $("listes");
  const items = normaliserListes(etat.donnees.listes);
  if (!items.length) {
    bloc.hidden = true;
    bloc.innerHTML = "";
    bloc.removeAttribute("data-vide");
    return;
  }
  bloc.hidden = false;
  bloc.innerHTML = `<h2>Listes</h2>${items
    .map((l) => {
      if (l.formatInconnu && !l.logement_ids.length) {
        return `<article class="carte"><h3>${echap(l.titre)}</h3><p class="muted">Format de liste non reconnu pour l’instant — rien à afficher.</p></article>`;
      }
      const cartes = l.logement_ids
        .map((id) => logementParId(id))
        .filter(Boolean)
        .map((loge) => `<li><a href="#logement-${echap(loge.id)}">${echap(loge.titre || loge.adresse || loge.id)}</a></li>`)
        .join("");
      return `<article class="carte carte--liste">
        <details class="pliable">
          <summary class="carte__sommaire">
            <div class="carte__titre">
              <h3>${echap(l.titre)}</h3>
              <p class="meta-recherche">${l.logement_ids.length} logement${l.logement_ids.length > 1 ? "s" : ""}</p>
            </div>
          </summary>
          ${cartes ? `<ul class="liste-liens">${cartes}</ul>` : `<p class="muted">Liste vide.</p>`}
        </details>
      </article>`;
    })
    .join("")}`;
}

function htmlInclusions(inc) {
  if (!inc || typeof inc !== "object") return `<p class="muted">Inclusions : non indiquées</p>`;
  return `<ul class="inclusions">${INCLUSION_LIBELLES.map(([cle, lib]) => {
    const v = inc[cle];
    let cls = "inc inc--inconnu";
    let txt = "inconnu";
    if (v === true) {
      cls = "inc inc--oui";
      txt = "inclus";
    } else if (v === false) {
      cls = "inc inc--non";
      txt = "non inclus";
    }
    return `<li class="${cls}"><span>${echap(lib)}</span> <em>${echap(txt)}</em></li>`;
  }).join("")}</ul>`;
}

function htmlMetro(metro) {
  if (!metro || typeof metro !== "object" || (metro.station == null && metro.minutes_pied == null && metro.distance_m == null)) {
    return `<p class="muted">Métro : non indiqué</p>`;
  }
  const bits = [];
  if (metro.station) bits.push(metro.station);
  if (metro.minutes_pied != null) bits.push(formaterMinutes(metro.minutes_pied) + " à pied");
  if (metro.distance_m != null) bits.push(`${Number(metro.distance_m).toLocaleString("fr-CA")} m`);
  return `<p class="metro"><span class="lib">Métro</span> ${echap(bits.join(" · "))}</p>`;
}

function htmlUnites(unites) {
  if (!Array.isArray(unites) || !unites.length) return "";
  return `<div class="unites">
    <h4>Unités relevées sur la source</h4>
    <ul>${unites
      .map((u) => {
        const bits = [];
        if (u.numero) bits.push(`#${u.numero}`);
        if (u.type) bits.push(u.type);
        if (u.loyer_cad != null) bits.push(formaterArgent(u.loyer_cad));
        if (u.disponibilite_texte) bits.push(u.disponibilite_texte);
        return `<li><strong>${echap(bits.join(" · ") || "Unité")}</strong>${
          u.notes ? `<span> — ${echap(u.notes)}</span>` : ""
        }</li>`;
      })
      .join("")}</ul>
  </div>`;
}

function htmlLoyer(loge) {
  if (loge.loyer_cad != null && loge.loyer_max_cad != null && loge.loyer_max_cad !== loge.loyer_cad) {
    return `${formaterArgent(loge.loyer_cad)} à ${formaterArgent(loge.loyer_max_cad)}`;
  }
  return formaterArgent(loge.loyer_cad);
}

function htmlCarte(loge, reco, provenanceTxt) {
  const st = ficheStatut(loge.id);
  const url = urlSur(loge.url);
  const maps = urlSur(loge.google_maps_url);
  const notes = notesListe(loge);
  const notesFlag = notes.filter(aVerifier);
  const notesAutres = notes.filter((n) => !aVerifier(n));
  const options = STATUTS_SUGGERES.map(
    (s) => `<option value="${echap(s.code)}"${s.code === st.statut ? " selected" : ""}>${echap(s.libelle)}</option>`
  ).join("");
  const typeTxt = loge.type || "Non indiqué";
  const superf = loge.superficie_pi2 != null ? `${Number(loge.superficie_pi2).toLocaleString("fr-CA")} pi²` : "Non indiquée";
  const laveuse =
    loge.laveuse_secheuse && LAVEUSE_LIBELLES[loge.laveuse_secheuse]
      ? LAVEUSE_LIBELLES[loge.laveuse_secheuse]
      : loge.laveuse_secheuse
        ? loge.laveuse_secheuse
        : "Non indiquée";
  const meuble = loge.meuble === true ? "Meublé" : loge.meuble === false ? "Non meublé" : null;
  const cession =
    loge.cession_ou_sous_location === "cession"
      ? "Cession de bail"
      : loge.cession_ou_sous_location === "sous-location"
        ? "Sous-location"
        : null;
  const badges = [];
  if (reco) badges.push(`<span class="badge badge--reco">Choix ${reco.rang != null ? echap(reco.rang) : ""}</span>`);
  if (notesFlag.length) badges.push(`<span class="badge badge--verifier">À vérifier</span>`);
  if (loge.adresse_approximative) badges.push(`<span class="badge badge--approx">Adresse approximative</span>`);
  if (cession) badges.push(`<span class="badge">${echap(cession)}</span>`);
  if (meuble) badges.push(`<span class="badge">${echap(meuble)}</span>`);

  const majTxt =
    st.maj && (st.statut !== "nouveau" || st.favori)
      ? `<p class="maj-fiche">Maj. ${echap(formaterDate(st.maj, true))}${st.par ? ` · ${echap(st.par)}` : ""} (heure de Toronto)</p>`
      : "";

  const badgesSommaire = [];
  if (reco) badgesSommaire.push(`<span class="badge badge--reco">Choix ${reco.rang != null ? echap(reco.rang) : ""}</span>`);
  if (notesFlag.length) badgesSommaire.push(`<span class="badge badge--verifier">À vérifier</span>`);
  const badgesDetail = badges.filter((b) => !b.includes("badge--reco") && !b.includes("badge--verifier"));

  return `<article class="carte" id="logement-${echap(loge.id)}" data-id="${echap(loge.id)}" data-statut="${echap(st.statut)}" data-favori="${st.favori ? "1" : "0"}">
    <div class="carte__ligne">
    <details class="pliable pliable--carte">
      <summary class="carte__sommaire">
        <div class="carte__titre">
          <h3>${echap(loge.titre || loge.adresse || loge.id)}</h3>
          <p class="quartier">${echap(loge.quartier)}${loge.secteur ? ` · ${echap(loge.secteur)}` : ""}</p>
          ${provenanceTxt ? `<p class="provenance">${echap(provenanceTxt)}</p>` : ""}
          <p class="loyer loyer--sommaire">${echap(htmlLoyer(loge))}<span class="loyer__type"> · ${echap(typeTxt)}</span></p>
          ${badgesSommaire.length ? `<div class="badges badges--sommaire">${badgesSommaire.join("")}</div>` : ""}
        </div>
      </summary>
      <div class="carte__detail">
        ${badgesDetail.length ? `<div class="badges">${badgesDetail.join("")}</div>` : ""}
        <p class="loyer">${echap(htmlLoyer(loge))}<span class="loyer__type"> · ${echap(typeTxt)} · ${echap(superf)}</span></p>
        ${
          loge.cout_total_estime_cad != null
            ? `<p class="cout">Coût total estimé : ${echap(formaterArgent(loge.cout_total_estime_cad))}</p>`
            : `<p class="cout muted">Coût total estimé : non calculé</p>`
        }
        <p class="adresse">${echap(loge.adresse || "Adresse non indiquée")}${loge.code_postal && !(loge.adresse || "").includes(loge.code_postal) ? ` · ${echap(loge.code_postal)}` : ""}</p>
        ${htmlMetro(loge.metro)}
        <p class="laveuse"><span class="lib">Laveuse-sécheuse</span> ${echap(laveuse)}</p>
        ${htmlInclusions(loge.inclusions)}
        ${htmlUnites(loge.unites)}
        ${
          notesFlag.length
            ? `<ul class="notes-verifier">${notesFlag.map((n) => `<li><span class="badge badge--verifier">À vérifier</span> ${echap(n)}</li>`).join("")}</ul>`
            : ""
        }
        ${
          notesAutres.length
            ? `<ul class="notes">${notesAutres.map((n) => `<li>${echap(n)}</li>`).join("")}</ul>`
            : ""
        }
        ${reco && reco.raison ? `<p class="raison-carte">${echap(reco.raison)}</p>` : ""}
        <p class="liens">
          ${url ? `<a class="btn-lien" href="${echap(url)}" target="_blank" rel="noopener">Annonce (${echap(loge.source || "lien")})</a>` : `<span class="muted">Annonce indisponible</span>`}
          ${maps ? `<a class="btn-lien btn-lien--maps" href="${echap(maps)}" target="_blank" rel="noopener">Google Maps</a>` : `<span class="muted">Maps indisponible</span>`}
        </p>
        <p class="meta-source">Source : ${echap(loge.source || "non indiquée")}${
          loge.disponibilite_texte || loge.disponibilite
            ? ` · Dispo. ${echap(loge.disponibilite_texte || formaterDate(loge.disponibilite))}`
            : ""
        }</p>
        ${majTxt}
      </div>
    </details>
        <div class="carte__actions">
          ${
            url
              ? `<a class="btn-lien btn-lien--sommaire" href="${echap(url)}" target="_blank" rel="noopener" data-action="annonce-sommaire">Annonce</a>`
              : `<span class="muted carte__annonce-absente">Annonce indisponible</span>`
          }
          <button type="button" class="btn-favori" aria-pressed="${st.favori ? "true" : "false"}" aria-label="${st.favori ? "Retirer des favoris" : "Ajouter aux favoris"}" data-action="favori">
            <span aria-hidden="true">${st.favori ? "★" : "☆"}</span>
          </button>
          <label class="sr-only" for="statut-${echap(loge.id)}">Statut</label>
          <select id="statut-${echap(loge.id)}" class="select-statut" data-action="statut">${options}</select>
        </div>
    </div>
  </article>`;
}

function logementsVisibles() {
  const rec = rechercheChoisie();
  const reco = vueFavoris() ? new Map() : recommandationsMap(rec);
  const ids = idsVue();
  const parId = new Map((etat.donnees.logements || []).map((l) => [l.id, l]));
  let liste = ids.map((id) => parId.get(id)).filter(Boolean);
  liste = liste.filter((l) => {
    const st = ficheStatut(l.id);
    if (etat.filtre === "tous") return true;
    return st.statut === etat.filtre;
  });
  if (etat.tri === "loyer-asc") {
    liste.sort((a, b) => (a.loyer_cad ?? Infinity) - (b.loyer_cad ?? Infinity));
  } else if (etat.tri === "loyer-desc") {
    liste.sort((a, b) => (b.loyer_cad ?? -Infinity) - (a.loyer_cad ?? -Infinity));
  }
  return { liste, reco };
}

function compterFiltres() {
  const ids = idsVue();
  const parId = new Map((etat.donnees.logements || []).map((l) => [l.id, l]));
  const comptes = { tous: 0 };
  for (const s of STATUTS_SUGGERES) comptes[s.code] = 0;
  for (const id of ids) {
    if (!parId.has(id)) continue;
    const st = ficheStatut(id);
    comptes.tous += 1;
    comptes[st.statut] = (comptes[st.statut] || 0) + 1;
  }
  return comptes;
}

function rendreFiltres() {
  if (etat.filtre === "favoris") etat.filtre = "tous";
  const comptes = compterFiltres();
  const bar = $("filtres");
  const boutons = [
    { code: "tous", libelle: "Tous" },
    ...STATUTS_SUGGERES,
  ];
  bar.innerHTML = boutons
    .map(
      (b) => `<button type="button" class="filtre" data-filtre="${echap(b.code)}" aria-pressed="${
        etat.filtre === b.code ? "true" : "false"
      }">${echap(b.libelle)} <span class="nb">${comptes[b.code] ?? 0}</span></button>`
    )
    .join("");
}

function idsDetailsOuverts(racine, attr) {
  if (!racine) return [];
  return [...racine.querySelectorAll("details[open]")]
    .map((d) => d.closest(`[${attr}]`)?.getAttribute(attr))
    .filter(Boolean);
}

function restaurerDetailsOuverts(racine, attr, ids) {
  for (const id of ids) {
    const carte = racine.querySelector(`[${attr}="${CSS.escape(id)}"]`);
    const det = carte && carte.querySelector("details");
    if (det) det.open = true;
  }
}

function ouvrirLogementCible() {
  const id = (location.hash || "").replace(/^#/, "");
  if (!id) return;
  const el = document.getElementById(id);
  if (!el) return;
  const det = el.querySelector("details");
  if (det) det.open = true;
}

function rendreListe() {
  rendreFiltres();
  const { liste, reco } = logementsVisibles();
  const racine = $("liste");
  const ouverts = idsDetailsOuverts(racine, "data-id");
  const actif = document.activeElement && document.activeElement.id;
  $("compte-liste").textContent = `${liste.length} logement${liste.length > 1 ? "s" : ""} affiché${liste.length > 1 ? "s" : ""}`;
  if (!liste.length) {
    racine.innerHTML = vueFavoris() && etat.filtre === "tous"
      ? `<p class="vide">Aucun favori pour le moment. Touche l’étoile sur une annonce pour l’ajouter à cette liste.</p>`
      : `<p class="vide">Aucun logement pour ce filtre.</p>`;
    return;
  }
  racine.innerHTML = liste
    .map((l) => {
      const prov = vueFavoris() ? texteProvenance(l.id) : "";
      return htmlCarte(l, reco.get(l.id), prov);
    })
    .join("");
  restaurerDetailsOuverts(racine, "data-id", ouverts);
  if (actif) {
    const el = document.getElementById(actif);
    if (el) el.focus();
  }
  ouvrirLogementCible();
}

function rendreTout() {
  majBandeau();
  appliquerRechercheMemorisee();
  rendreSelecteurRecherche();
  rendreBlocRecherche();
  rendreListes();
  rendreListe();
  const g = etat.donnees.genere_le;
  $("meta-donnees").textContent = g
    ? `Données générées le ${formaterDate(g, true)} (heure de Toronto)${etat.sourceDonnees === "github" ? " · chargées depuis le dépôt privé" : " · exemples fictifs (fichier local)"}`
    : etat.sourceDonnees === "github"
      ? "Données chargées depuis le dépôt privé"
      : "Exemples fictifs (fichier local)";
}

function ouvrirReglages() {
  const dlg = $("dialog-reglages");
  $("champ-prenom").value = prenomActuel();
  $("champ-jeton").value = jetonPresent() ? localStorage.getItem(CLE_JETON) : "";
  const conf = $("etat-config");
  if (configGithubPrete(cfg)) {
    conf.textContent = `Dépôt configuré : ${cfg.GITHUB_OWNER}/${cfg.GITHUB_REPO} (branche ${cfg.GITHUB_BRANCH || "main"}).`;
  } else {
    conf.textContent = "Aucun dépôt n’est configuré pour l’instant (propriétaire et nom vides dans js/config.js). Le mode local reste actif, même avec un jeton.";
  }
  dlg.showModal();
  $("champ-prenom").focus();
}

function fermerReglages() {
  const dlg = $("dialog-reglages");
  if (dlg.open) dlg.close();
  $("champ-jeton").value = "";
}

function lierEvenements() {
  function montrerVue(nom) {
    const logements = nom === "logements";
    $("vue-logements").hidden = !logements;
    $("vue-achats").hidden = logements;
    $("onglet-logements").setAttribute("aria-selected", logements ? "true" : "false");
    $("onglet-achats").setAttribute("aria-selected", logements ? "false" : "true");
  }
  $("onglet-logements").addEventListener("click", () => montrerVue("logements"));
  $("onglet-achats").addEventListener("click", () => montrerVue("achats"));
  lierAchats({ toast });
  $("btn-reglages").addEventListener("click", ouvrirReglages);
  $("btn-fermer-reglages").addEventListener("click", fermerReglages);
  $("form-reglages").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const prenom = $("champ-prenom").value.trim();
    const jeton = $("champ-jeton").value.trim();
    if (prenom) localStorage.setItem(CLE_PRENOM, prenom);
    else localStorage.removeItem(CLE_PRENOM);
    if (jeton) localStorage.setItem(CLE_JETON, jeton);
    else localStorage.removeItem(CLE_JETON);
    fermerReglages();
    etat.erreurAcces = null;
    reinitialiserErreurAccesAchats();
    majBandeau();
    toast("Réglages enregistrés sur cet appareil.");
    try {
      await chargerEtAfficher();
      if (modeSyncPossible() && etat.sourceDonnees === "github") {
        toast("Statuts synchronisés.");
      } else if (modeSyncPossible() && messageErreurJeton(etat.erreurAcces)) {
        toast("Réglages enregistrés, synchro impossible pour le moment.");
      }
    } catch (err) {
      console.warn(err);
      toast("Réglages enregistrés, synchro impossible pour le moment.");
    }
  });
  $("btn-oublier").addEventListener("click", () => {
    localStorage.removeItem(CLE_JETON);
    $("champ-jeton").value = "";
    etat.erreurAcces = null;
    reinitialiserErreurAccesAchats();
    majBandeau();
    toast("Jeton oublié sur cet appareil.");
  });
  $("select-recherche").addEventListener("change", (ev) => {
    etat.rechercheId = ev.target.value;
    sauverRechercheChoisie();
    etat.filtre = "tous";
    rendreBlocRecherche();
    rendreListe();
  });
  $("filtres").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-filtre]");
    if (!btn) return;
    etat.filtre = btn.getAttribute("data-filtre");
    rendreListe();
  });
  $("tri").addEventListener("change", (ev) => {
    etat.tri = ev.target.value;
    rendreListe();
  });
  $("liste").addEventListener("click", async (ev) => {
    if (ev.target.closest(".carte__actions")) ev.stopPropagation();
    const btn = ev.target.closest("[data-action='favori']");
    if (!btn) return;
    const carte = btn.closest("[data-id]");
    if (!carte) return;
    const id = carte.getAttribute("data-id");
    const actuel = ficheStatut(id);
    await enregistrerFiche(id, { favori: !actuel.favori });
  });
  $("liste").addEventListener("pointerdown", (ev) => {
    if (ev.target.closest(".carte__actions")) ev.stopPropagation();
  });
  $("liste").addEventListener("change", async (ev) => {
    const sel = ev.target.closest("[data-action='statut']");
    if (!sel) return;
    const carte = sel.closest("[data-id]");
    if (!carte) return;
    await enregistrerFiche(carte.getAttribute("data-id"), { statut: sel.value });
  });
  window.addEventListener("hashchange", ouvrirLogementCible);
}

async function chargerEtAfficher() {
  if (modeSyncPossible()) {
    try {
      await Promise.all([synchroniserDepuisGithub(), synchroniserAchatsDepuisGithub()]);
    } catch (err) {
      console.warn(err);
      noterErreurAcces(err);
      toast("Synchro des statuts impossible, mode local.");
    }
  }
  const { data, source } = await chargerRecherches();
  etat.donnees = data;
  etat.sourceDonnees = source;
  try {
    await chargerAchats();
  } catch (err) {
    console.warn(err);
    noterErreurAcces(err);
  }
  rendreTout();
  rendreAchats();
}

async function demarrer() {
  lierEvenements();
  chargerStatutsLocaux();
  chargerStatutsAchatsLocaux();
  majBandeau();
  try {
    await chargerEtAfficher();
  } catch (err) {
    console.error(err);
    $("liste").innerHTML = `<p class="erreur">Impossible de charger les logements. Vérifie que le site est servi en local (python3 -m http.server).</p>`;
  }
}

// Jeton transmis par code QR (#jeton=…) : effacé de l’adresse aussitôt, avant la synchro.
const resultatJetonQr = traiterFragmentJeton({ location, history, storage: localStorage, cle: CLE_JETON });
afficherAvisJeton(resultatJetonQr.etat);
demarrer();
