/**
 * Configuration du jeton par code QR : l’adresse contient #jeton=<valeur> (ou #token=<valeur>).
 * Le fragment (après le #) n’est jamais envoyé à un serveur. On l’efface de l’adresse AUSSITÔT,
 * avant toute autre opération. Le jeton n’est jamais écrit dans la console.
 */

const PREFIXES_VALIDES = ["github_pat_", "ghp_"];
const FORMAT = /^[A-Za-z0-9_]{20,255}$/;

/** Vrai si le texte ressemble à un jeton GitHub (préfixe + caractères permis). Ne lit rien d’autre. */
export function formatJetonValide(valeur) {
  if (typeof valeur !== "string") return false;
  if (!PREFIXES_VALIDES.some((p) => valeur.startsWith(p))) return false;
  return FORMAT.test(valeur);
}

/** Extrait la valeur du fragment, ou null s’il n’y a pas de paramètre jeton/token. */
export function extraireJetonDuFragment(hash) {
  if (typeof hash !== "string" || hash.length < 2) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  for (const nom of ["jeton", "token"]) {
    if (params.has(nom)) return params.get(nom) ?? "";
  }
  return null;
}

/**
 * Traite le fragment de l’adresse.
 * Retourne { etat: "aucun" | "enregistre" | "invalide" }.
 * 1) lit le fragment, 2) l’efface aussitôt (replaceState), 3) valide et enregistre.
 */
export function traiterFragmentJeton({ location, history, storage, cle }) {
  const brut = extraireJetonDuFragment(location.hash);
  if (brut === null) return { etat: "aucun" };
  // Effacer d’abord, avant tout autre traitement.
  history.replaceState(null, "", location.pathname + location.search);
  const valeur = brut.trim();
  if (!formatJetonValide(valeur)) return { etat: "invalide" };
  storage.setItem(cle, valeur);
  return { etat: "enregistre" };
}
