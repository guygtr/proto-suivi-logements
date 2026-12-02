/**
 * Choix de la recherche affichée et liste générale Favoris.
 * Logique pure, testable sans le DOM.
 */

export const CLE_RECHERCHE = "suivi-logements-recherche";
export const ID_FAVORIS = "favoris";

export function listeRecherches(donnees) {
  return Array.isArray(donnees && donnees.recherches) ? donnees.recherches : [];
}

export function rechercheParId(donnees, id) {
  if (!id) return null;
  return listeRecherches(donnees).find((r) => r.id === id) || null;
}

export function recherchesParDateDesc(donnees) {
  return listeRecherches(donnees)
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a && a.date) || 0;
      const tb = Date.parse(b && b.date) || 0;
      if (tb !== ta) return tb - ta;
      return String((a && a.id) || "").localeCompare(String((b && b.id) || ""), "fr");
    });
}

/** Par défaut : la recherche en force si elle existe encore, sinon la plus récente. */
export function rechercheParDefautId(donnees) {
  const enForce = donnees && donnees.en_force && donnees.en_force.recherche_id;
  if (enForce && rechercheParId(donnees, enForce)) return enForce;
  const plusRecente = recherchesParDateDesc(donnees)[0];
  return plusRecente ? plusRecente.id : ID_FAVORIS;
}

export function resoudreRechercheChoisie(sauve, donnees) {
  if (sauve === ID_FAVORIS) return ID_FAVORIS;
  if (sauve && rechercheParId(donnees, sauve)) return sauve;
  return rechercheParDefautId(donnees);
}

export function chargerRechercheChoisie(storage, donnees) {
  const sauve = storage && typeof storage.getItem === "function" ? storage.getItem(CLE_RECHERCHE) : null;
  return resoudreRechercheChoisie(sauve, donnees);
}

export function sauverRechercheChoisie(storage, id) {
  if (!storage || typeof storage.setItem !== "function") return;
  if (!id) {
    if (typeof storage.removeItem === "function") storage.removeItem(CLE_RECHERCHE);
    return;
  }
  storage.setItem(CLE_RECHERCHE, id);
}

function uniqueIds(ids) {
  const out = [];
  const vus = new Set();
  for (const id of ids || []) {
    if (typeof id !== "string" || !id || vus.has(id)) continue;
    vus.add(id);
    out.push(id);
  }
  return out;
}

export function idsLogementsRecherche(donnees, rechercheId) {
  const rec = rechercheParId(donnees, rechercheId);
  if (!rec) return [];
  if (Array.isArray(rec.logement_ids) && rec.logement_ids.length) {
    return uniqueIds(rec.logement_ids);
  }
  const ef = (donnees && donnees.en_force) || {};
  if (ef.recherche_id === rechercheId && Array.isArray(ef.logement_ids)) {
    return uniqueIds(ef.logement_ids);
  }
  return [];
}

function estFavori(statuts, id) {
  const f = statuts && statuts[id];
  return Boolean(f && f.favori);
}

function normaliserDonnees(logementsOuDonnees) {
  if (Array.isArray(logementsOuDonnees)) {
    return { logements: logementsOuDonnees, recherches: [] };
  }
  return logementsOuDonnees && typeof logementsOuDonnees === "object" ? logementsOuDonnees : {};
}

/** Favoris de toutes les recherches, sans doublon. Accepte (donnees, statuts) ou (logements, statuts). */
export function idsFavoris(logementsOuDonnees, statuts) {
  const donnees = normaliserDonnees(logementsOuDonnees);
  const connus = new Set(((donnees && donnees.logements) || []).map((l) => l && l.id).filter(Boolean));
  const ids = [];
  const vus = new Set();
  for (const rec of recherchesParDateDesc(donnees)) {
    for (const id of rec.logement_ids || []) {
      if (vus.has(id) || !connus.has(id)) continue;
      vus.add(id);
      if (estFavori(statuts, id)) ids.push(id);
    }
  }
  for (const l of (donnees && donnees.logements) || []) {
    if (!l || !l.id || vus.has(l.id)) continue;
    vus.add(l.id);
    if (estFavori(statuts, l.id)) ids.push(l.id);
  }
  return ids;
}

export function idsLogementsSelection(donnees, statuts, selectionId) {
  if (selectionId === ID_FAVORIS) return idsFavoris(donnees, statuts);
  return idsLogementsRecherche(donnees, selectionId);
}

/** Alias utilisé par l’interface : (selectionId, donnees, statuts). */
export function idsDeLaVue(selectionId, donnees, statuts) {
  return idsLogementsSelection(donnees, statuts, selectionId);
}

export function recherchesOrigine(donnees, logementId) {
  return provenances(logementId, listeRecherches(donnees));
}

export function provenances(logementId, recherches) {
  if (!logementId) return [];
  return (Array.isArray(recherches) ? recherches : []).filter((r) => (r.logement_ids || []).includes(logementId));
}

export function optionsSelecteur(donnees, statuts) {
  const enForceId = donnees && donnees.en_force && donnees.en_force.recherche_id;
  const options = [
    {
      id: ID_FAVORIS,
      titre: "Favoris",
      date: null,
      nombre: idsFavoris(donnees, statuts).length,
      estFavoris: true,
      enForce: false,
    },
  ];
  for (const rec of recherchesParDateDesc(donnees)) {
    options.push({
      id: rec.id,
      titre: rec.titre || rec.id,
      date: rec.date || null,
      nombre: idsLogementsRecherche(donnees, rec.id).length,
      estFavoris: false,
      enForce: rec.id === enForceId,
    });
  }
  return options;
}

export function libelleOptionFavoris(nombre) {
  return `Favoris (${nombre || 0})`;
}

export function libelleOptionRecherche(rec, formaterDateFn) {
  if (!rec) return "";
  const n = Array.isArray(rec.logement_ids) ? uniqueIds(rec.logement_ids).length : rec.nombre || 0;
  return libelleOption(
    {
      titre: rec.titre || rec.id,
      date: rec.date || null,
      nombre: n,
      estFavoris: false,
    },
    formaterDateFn
  );
}

export function libelleOption(opt, formaterDateFn) {
  if (!opt) return "";
  if (opt.estFavoris) return libelleOptionFavoris(opt.nombre);
  const dateTxt = opt.date && typeof formaterDateFn === "function" ? formaterDateFn(opt.date) : opt.date || "";
  const n = opt.nombre || 0;
  const nb = `${n} logement${n > 1 ? "s" : ""}`;
  return [opt.titre, dateTxt, nb].filter(Boolean).join(" · ");
}

export function libelleProvenance(recherches, formaterDateFn) {
  const liste = Array.isArray(recherches) ? recherches.filter(Boolean) : [];
  if (!liste.length) return "";
  const bits = liste.map((r) => {
    const titre = r.titre || r.id || "";
    const dateTxt = r.date && typeof formaterDateFn === "function" ? formaterDateFn(r.date) : "";
    return dateTxt ? `${titre} (${dateTxt})` : titre;
  });
  if (bits.length === 1) return `Vu dans ${bits[0]}`;
  if (bits.length === 2) return `Vu dans ${bits[0]} et ${bits[1]}`;
  return `Vu dans ${bits.slice(0, -1).join(", ")} et ${bits[bits.length - 1]}`;
}

/** Appliquer un changement de favori (copie des statuts, sans mutation de l’original). */
export function appliquerFavori(statuts, id, favori, meta = {}) {
  const actuel = (statuts && statuts[id]) || {};
  return {
    ...(statuts && typeof statuts === "object" ? statuts : {}),
    [id]: {
      statut: actuel.statut || "nouveau",
      favori: Boolean(favori),
      maj: meta.maj || actuel.maj || null,
      par: meta.par != null ? meta.par : actuel.par || "",
    },
  };
}
