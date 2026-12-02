/**
 * Tests de la configuration du jeton par fragment d’adresse (#jeton=…).
 * Le jeton ci-dessous est un FAUX jeton bidon, construit par morceaux.
 */
import { formatJetonValide, extraireJetonDuFragment, traiterFragmentJeton } from "../js/jeton-qr.js";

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

const fauxFin = "TEST_BIDON_".repeat(4);
const fauxFin2 = "TEST_BIDON_".repeat(4);
const fauxA = "github_pat_" + fauxFin;
const fauxB = "ghp_" + fauxFin2;

function simuler(hash) {
  const appels = [];
  const stock = new Map();
  const location = { hash, pathname: "/proto-suivi-logements/", search: "" };
  const history = {
    replaceState(...a) {
      appels.push(["replaceState", ...a]);
      location.hash = "";
    },
  };
  const storage = {
    setItem(k, v) {
      appels.push(["setItem", k]);
      stock.set(k, v);
    },
    getItem: (k) => stock.get(k) ?? null,
  };
  const r = traiterFragmentJeton({ location, history, storage, cle: "suivi-logements-jeton" });
  return { r, appels, stock, location };
}

console.log("1) Format");
assert(formatJetonValide(fauxA), "github_pat_ accepté");
assert(formatJetonValide(fauxB), "ghp_ accepté");
assert(!formatJetonValide("abc123_TEST_BIDON_TEST_BIDON"), "mauvais préfixe refusé");
assert(!formatJetonValide("github_pat_"), "préfixe seul refusé");
assert(!formatJetonValide("github_pat_" + "x y z".repeat(10)), "espaces refusés");
assert(!formatJetonValide(""), "vide refusé");
assert(!formatJetonValide(null), "null refusé");

console.log("2) Extraction du fragment");
assert(extraireJetonDuFragment("#jeton=" + fauxA) === fauxA, "#jeton=");
assert(extraireJetonDuFragment("#token=" + fauxA) === fauxA, "#token=");
assert(extraireJetonDuFragment("") === null, "pas de fragment");
assert(extraireJetonDuFragment("#liste") === null, "ancre normale ignorée (#liste)");

console.log("3) Traitement");
{
  const { r, appels, stock, location } = simuler("#jeton=" + fauxA);
  assert(r.etat === "enregistre", "jeton valide : enregistré");
  assert(stock.get("suivi-logements-jeton") === fauxA, "même clé localStorage que Réglages");
  assert(location.hash === "", "fragment effacé");
  assert(appels[0][0] === "replaceState", "le fragment est effacé AVANT l’enregistrement");
}
{
  const { r, stock, location } = simuler("#token=" + fauxB);
  assert(r.etat === "enregistre" && stock.size === 1 && location.hash === "", "#token= avec ghp_");
}
{
  const { r, appels, stock, location } = simuler("#jeton=pas-un-jeton");
  assert(r.etat === "invalide", "format invalide : erreur");
  assert(stock.size === 0, "format invalide : rien enregistré");
  assert(location.hash === "" && appels[0][0] === "replaceState", "format invalide : fragment quand même effacé");
}
{
  const { r, appels } = simuler("#liste");
  assert(r.etat === "aucun" && appels.length === 0, "ancre normale : rien touché");
}

console.log("");
console.log(`${reussis} réussis, ${echoues} échec(s)`);
if (echoues) process.exit(1);
