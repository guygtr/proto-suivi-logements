/**
 * Tests du sélecteur de recherche et de la liste Favoris (données fictives, pas de GitHub).
 */
import {
  CLE_RECHERCHE,
  ID_FAVORIS,
  appliquerFavori,
  chargerRechercheChoisie,
  idsDeLaVue,
  idsFavoris,
  idsLogementsRecherche,
  idsLogementsSelection,
  libelleOption,
  libelleOptionFavoris,
  libelleOptionRecherche,
  libelleProvenance,
  optionsSelecteur,
  provenances,
  rechercheParDefautId,
  recherchesOrigine,
  resoudreRechercheChoisie,
  sauverRechercheChoisie,
} from "../js/recherches.js";

let echoues = 0;
let reussis = 0;

function assert(cond, titre) {
  if (cond) {
    reussis += 1;
    console.log(`  OK  ${titre}`);
  } else {
    echoues += 1;
    console.log(`  ECHEC  ${titre}`);
  }
}

function egal(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

const donnees = {
  en_force: { recherche_id: "r-recente" },
  recherches: [
    {
      id: "r-ancienne",
      titre: "Recherche d’octobre",
      date: "2026-10-15",
      logement_ids: ["log-a", "log-partage"],
    },
    {
      id: "r-recente",
      titre: "Recherche de décembre",
      date: "2026-12-01",
      logement_ids: ["log-b", "log-partage", "log-c"],
    },
  ],
  logements: [
    { id: "log-a", titre: "A" },
    { id: "log-b", titre: "B" },
    { id: "log-c", titre: "C" },
    { id: "log-partage", titre: "Partagé" },
    { id: "log-orphelin", titre: "Hors recherche" },
  ],
};

console.log("1) Sélecteur : options et défaut");
assert(rechercheParDefautId(donnees) === "r-recente", "par défaut : la recherche en force");
assert(
  rechercheParDefautId({ recherches: donnees.recherches, logements: donnees.logements }) === "r-recente",
  "sans en_force : la plus récente par date"
);
assert(
  rechercheParDefautId({
    en_force: { recherche_id: "disparue" },
    recherches: [
      { id: "r-ancienne", titre: "A", date: "2026-10-15", logement_ids: [] },
      { id: "r-autre", titre: "B", date: "2026-11-01", logement_ids: [] },
    ],
  }) === "r-autre",
  "en_force introuvable : repli sur la plus récente"
);

const opts = optionsSelecteur(donnees, {});
assert(opts[0].id === ID_FAVORIS && opts[0].estFavoris && opts[0].nombre === 0, "Favoris est la première option, compte 0");
assert(opts[1].id === "r-recente" && opts[1].enForce && opts[1].nombre === 3, "ensuite la plus récente (en force), 3 logements");
assert(opts[2].id === "r-ancienne" && !opts[2].enForce && opts[2].nombre === 2, "puis l’ancienne, 2 logements");
assert(libelleOption(opts[0]) === "Favoris (0)", "libellé Favoris avec le nombre");
assert(
  libelleOption(opts[1], (d) => (d === "2026-12-01" ? "1er décembre 2026" : d)) ===
    "Recherche de décembre · 1er décembre 2026 · 3 logements",
  "libellé d’une recherche : titre, date, nombre"
);

console.log("2) Sélecteur : une recherche à la fois et mémoire locale");
assert(egal(idsLogementsSelection(donnees, {}, "r-recente"), ["log-b", "log-partage", "log-c"]), "la récente n’affiche que ses logements");
assert(egal(idsLogementsSelection(donnees, {}, "r-ancienne"), ["log-a", "log-partage"]), "l’ancienne n’affiche que les siens");
assert(!idsLogementsSelection(donnees, {}, "r-recente").includes("log-a"), "log-a n’apparaît pas dans la récente");

const memoire = new Map();
const storage = {
  getItem: (k) => (memoire.has(k) ? memoire.get(k) : null),
  setItem: (k, v) => memoire.set(k, v),
  removeItem: (k) => memoire.delete(k),
};

assert(chargerRechercheChoisie(storage, donnees) === "r-recente", "sans clé : défaut en force");
sauverRechercheChoisie(storage, "r-ancienne");
assert(memoire.get(CLE_RECHERCHE) === "r-ancienne", "la clé suivi-logements-recherche est écrite");
assert(chargerRechercheChoisie(storage, donnees) === "r-ancienne", "la recherche sauvée est reprise");
sauverRechercheChoisie(storage, ID_FAVORIS);
assert(chargerRechercheChoisie(storage, donnees) === ID_FAVORIS, "Favoris peut être mémorisé");
memoire.set(CLE_RECHERCHE, "recherche-disparue");
assert(chargerRechercheChoisie(storage, donnees) === "r-recente", "si la recherche n’existe plus : repli sur la plus récente / en force");
assert(resoudreRechercheChoisie("r-ancienne", donnees) === "r-ancienne", "id encore valide conservé");
assert(resoudreRechercheChoisie(null, donnees) === "r-recente", "null → défaut");

console.log("3) Favoris : ajout, retrait, pas de doublon, origine");
let statuts = {};
assert(idsFavoris(donnees, statuts).length === 0, "aucun favori au départ");

statuts = appliquerFavori(statuts, "log-partage", true, { par: "Guy" });
assert(statuts["log-partage"].favori === true, "appliquerFavori pose favori = vrai");
assert(egal(idsFavoris(donnees, statuts), ["log-partage"]), "une annonce étoilée apparaît dans Favoris une seule fois (présentée dans 2 recherches)");
assert(idsLogementsSelection(donnees, statuts, ID_FAVORIS).length === 1, "la sélection Favoris suit le même compte");

statuts = appliquerFavori(statuts, "log-a", true);
statuts = appliquerFavori(statuts, "log-b", true);
assert(egal(idsFavoris(donnees, statuts), ["log-b", "log-partage", "log-a"]), "ordre : recherche la plus récente d’abord, puis l’ancienne");
assert(optionsSelecteur(donnees, statuts)[0].nombre === 3, "le compteur Favoris du sélecteur passe à 3");
assert(libelleOption(optionsSelecteur(donnees, statuts)[0]) === "Favoris (3)", "libellé Favoris (3)");

statuts = appliquerFavori(statuts, "log-partage", false);
assert(!idsFavoris(donnees, statuts).includes("log-partage"), "retirer l’étoile l’enlève de Favoris");
assert(egal(idsFavoris(donnees, statuts), ["log-b", "log-a"]), "les autres favoris restent");
assert(optionsSelecteur(donnees, statuts)[0].nombre === 2, "compteur Favoris mis à jour après retrait");

statuts = appliquerFavori(statuts, "log-orphelin", true);
assert(idsFavoris(donnees, statuts).includes("log-orphelin"), "un favori hors recherche est quand même listé");

const originesPartage = recherchesOrigine(donnees, "log-partage").map((r) => r.id);
assert(originesPartage.includes("r-recente") && originesPartage.includes("r-ancienne") && originesPartage.length === 2, "l’annonce partagée indique ses deux recherches d’origine");
assert(egal(recherchesOrigine(donnees, "log-a").map((r) => r.id), ["r-ancienne"]), "log-a n’appartient qu’à l’ancienne");
assert(recherchesOrigine(donnees, "log-orphelin").length === 0, "un logement hors recherche n’a pas d’origine");

const idsRecherche = idsLogementsRecherche(donnees, "r-recente");
assert(!idsRecherche.includes("log-a"), "filtrer une recherche ne mélange pas les listes");
assert(idsFavoris(donnees, appliquerFavori({}, "inconnu", true)).length === 0, "un id inconnu étoilé n’entre pas dans Favoris");


console.log("4) API utilisée par l’interface");
assert(libelleOptionFavoris(0) === "Favoris (0)" && libelleOptionFavoris(2) === "Favoris (2)", "libelleOptionFavoris");
assert(
  libelleOptionRecherche({ id: "r", titre: "Recherche de décembre", date: "2026-12-01", logement_ids: ["a", "b", "c"] }, (d) =>
    d === "2026-12-01" ? "1er décembre 2026" : d
  ) === "Recherche de décembre · 1er décembre 2026 · 3 logements",
  "libelleOptionRecherche"
);
assert(egal(idsDeLaVue("r-recente", donnees, {}), ["log-b", "log-partage", "log-c"]), "idsDeLaVue d’une recherche");
assert(egal(idsDeLaVue(ID_FAVORIS, donnees, {}), []), "idsDeLaVue Favoris vide");
const stArr = appliquerFavori({}, "log-b", true);
assert(egal(idsFavoris(donnees.logements, stArr), ["log-b"]), "idsFavoris accepte un tableau de logements");
assert(egal(idsDeLaVue(ID_FAVORIS, donnees, stArr), ["log-b"]), "idsDeLaVue Favoris après ajout");
const prov = provenances("log-partage", donnees.recherches);
assert(prov.length === 2, "provenances trouve les deux recherches");
assert(libelleProvenance(prov, (d) => d).startsWith("Vu dans ") && libelleProvenance(prov, (d) => d).includes(" et "), "libellé « Vu dans A et B »");
assert(libelleProvenance(provenances("log-a", donnees.recherches)).includes("Vu dans Recherche d’octobre"), "une seule origine");
assert(libelleProvenance([]) === "" && libelleProvenance(null) === "", "sans origine : chaîne vide");

console.log("");
console.log(`${reussis} réussis, ${echoues} échec(s)`);
if (echoues) process.exit(1);
