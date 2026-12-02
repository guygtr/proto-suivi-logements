/**
 * Tests de la fusion et des conflits 409/422, avec un faux serveur (pas de vrai GitHub).
 */
import { fusionnerStatuts, creerClientGithub, encoderBase64Utf8, decoderBase64Utf8, messageErreurJeton } from "../js/sync.js";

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

console.log("1) Fusion par id");
const a = {
  "exemple-1": { statut: "a_visiter", favori: true, maj: "2026-12-01T18:00:00-05:00", par: "Guy" },
  "exemple-2": { statut: "nouveau", favori: false, maj: "2026-12-01T17:00:00-05:00", par: "Guy" },
};
const b = {
  "exemple-1": { statut: "rejete", favori: false, maj: "2026-12-01T17:30:00-05:00", par: "Marie" },
  "exemple-3": { statut: "visite", favori: true, maj: "2026-12-01T17:45:00-05:00", par: "Marie" },
};
const f = fusionnerStatuts(a, b);
assert(f["exemple-1"].statut === "a_visiter" && f["exemple-1"].par === "Guy", "le plus récent (Guy) l’emporte sur le même id");
assert(f["exemple-2"].statut === "nouveau", "l’entrée seulement locale est conservée");
assert(f["exemple-3"].statut === "visite", "l’entrée seulement distante est conservée");

const f2 = fusionnerStatuts(
  { x: { statut: "choisi", maj: "2026-12-01T18:00:00-05:00", par: "A" } },
  { x: { statut: "rejete", maj: "2026-12-01T18:00:00-05:00", par: "B" } }
);
assert(f2.x.par === "A" && f2.x.statut === "choisi", "à maj égale, l’entrée locale l’emporte");
assert(Object.keys(fusionnerStatuts(null, null)).length === 0, "null/null → objet vide");

console.log("2) Base64 UTF-8 (accents)");
const texte = "quartier : Plateau-Mont-Royal — 3½\n";
assert(decoderBase64Utf8(encoderBase64Utf8(texte)) === texte, "aller-retour UTF-8");

console.log("3) Faux serveur Contents : GET puis PUT, conflit 409 puis fusion");

function shaDe(obj) {
  const s = JSON.stringify(obj);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `sha-${h.toString(16)}`;
}

function creerFauxServeur(etatInitial = {}) {
  let fichier = JSON.parse(JSON.stringify(etatInitial));
  let sha = shaDe(fichier);
  let getCount = 0;
  let putCount = 0;
  const journal = [];

  function forcérConflitUneFois(nouvelleValeur) {
    fichier = JSON.parse(JSON.stringify(nouvelleValeur));
    sha = shaDe(fichier);
  }

  const fetchImpl = async (url, opts = {}) => {
    const methode = (opts.method || "GET").toUpperCase();
    journal.push(methode);
    if (methode === "GET") {
      getCount += 1;
      if (getCount === 1 && fichier && Object.keys(fichier).length === 0 && !etatInitial._existe) {
        // 404 si vide et jamais créé — seulement si demandé via drapeau
      }
      if (etatInitial._manquant && getCount === 1 && Object.keys(fichier).length === 0) {
        return reponse(404, { message: "Not Found" });
      }
      return reponse(200, {
        sha,
        content: encoderBase64Utf8(`${JSON.stringify(fichier, null, 2)}\n`),
        encoding: "base64",
      });
    }
    if (methode === "PUT") {
      putCount += 1;
      const corps = JSON.parse(opts.body);
      const attendu = sha;
      // Premier PUT : si le test a avancé le sha entre-temps, 409
      if (corps.sha !== attendu) {
        return reponse(putCount === 1 ? 409 : 422, { message: "sha was not current" });
      }
      fichier = JSON.parse(decoderBase64Utf8(corps.content));
      sha = shaDe(fichier);
      return reponse(200, { content: { sha } });
    }
    return reponse(405, { message: "Method not allowed" });
  };

  return { fetchImpl, obtenir: () => fichier, sha: () => sha, forcérConflitUneFois, journal, compteurs: () => ({ getCount, putCount }) };
}

function reponse(status, json) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
  };
}

{
  const distant = {
    "exemple-1": { statut: "nouveau", favori: false, maj: "2026-12-01T16:00:00-05:00", par: "Marie" },
    "exemple-9": { statut: "visite", favori: true, maj: "2026-12-01T16:30:00-05:00", par: "Marie" },
  };
  const faux = creerFauxServeur(distant);
  const client = creerClientGithub({
    owner: "exemple",
    repo: "proto-test",
    jeton: "demo",
    fetchImpl: faux.fetchImpl,
  });
  const locaux = {
    "exemple-1": { statut: "a_visiter", favori: true, maj: "2026-12-01T18:00:00-05:00", par: "Guy" },
    "exemple-2": { statut: "choisi", favori: true, maj: "2026-12-01T18:01:00-05:00", par: "Guy" },
  };
  const { data } = await client.sauverStatuts("data/statuts.json", locaux, "mise à jour");
  assert(data["exemple-1"].statut === "a_visiter", "PUT simple : le statut local plus récent est écrit");
  assert(data["exemple-2"].statut === "choisi", "PUT simple : le nouvel id local est ajouté");
  assert(data["exemple-9"].statut === "visite", "PUT simple : l’id distant intact est conservé");
  assert(faux.obtenir()["exemple-1"].statut === "a_visiter", "le faux fichier a bien été mis à jour");
}

{
  const distant = {
    "exemple-1": { statut: "nouveau", favori: false, maj: "2026-12-01T16:00:00-05:00", par: "A" },
  };
  const faux = creerFauxServeur(distant);
  const client = creerClientGithub({
    owner: "exemple",
    repo: "proto-test",
    jeton: "demo",
    fetchImpl: faux.fetchImpl,
  });
  // Après le GET initial, un autre utilisateur écrit avant notre PUT → sha périmé → 409
  const originaux = { ...faux.obtenir() };
  // On intercepte : on laisse le GET se faire, puis on change le fichier
  const fetch0 = faux.fetchImpl;
  let gets = 0;
  const fetchImpl = async (url, opts = {}) => {
    const methode = (opts.method || "GET").toUpperCase();
    if (methode === "GET") {
      gets += 1;
      const res = await fetch0(url, opts);
      if (gets === 1) {
        faux.forcérConflitUneFois({
          "exemple-1": { statut: "rejete", favori: false, maj: "2026-12-01T17:00:00-05:00", par: "Marie" },
          "exemple-8": { statut: "visite", favori: false, maj: "2026-12-01T17:05:00-05:00", par: "Marie" },
        });
      }
      return res;
    }
    return fetch0(url, opts);
  };
  const clientConflit = creerClientGithub({
    owner: "exemple",
    repo: "proto-test",
    jeton: "demo",
    fetchImpl,
  });
  const locaux = {
    "exemple-2": { statut: "a_visiter", favori: true, maj: "2026-12-01T18:00:00-05:00", par: "Guy" },
  };
  const { data } = await clientConflit.sauverStatuts("data/statuts.json", locaux, "mise à jour");
  assert(data["exemple-2"].statut === "a_visiter", "après 409 : l’ajout local est conservé");
  assert(data["exemple-8"].statut === "visite", "après 409 : l’ajout distant concurrent est conservé");
  assert(data["exemple-1"].statut === "rejete" && data["exemple-1"].par === "Marie", "après 409 : le statut distant plus récent que l’original est conservé");
  void originaux;
}

{
  // Même scénario avec 422 au lieu de 409
  const faux = creerFauxServeur({
    "exemple-1": { statut: "nouveau", favori: false, maj: "2026-12-01T16:00:00-05:00", par: "A" },
  });
  let gets = 0;
  let puts = 0;
  const fetch0 = faux.fetchImpl;
  const fetchImpl = async (url, opts = {}) => {
    const methode = (opts.method || "GET").toUpperCase();
    if (methode === "GET") {
      gets += 1;
      const res = await fetch0(url, opts);
      if (gets === 1) {
        faux.forcérConflitUneFois({
          "exemple-1": { statut: "choisi", favori: true, maj: "2026-12-01T19:00:00-05:00", par: "Marie" },
        });
      }
      return res;
    }
    if (methode === "PUT") {
      puts += 1;
      const res = await fetch0(url, opts);
      // Le premier PUT échoue déjà (sha) ; on force le code 422
      if (puts === 1 && !res.ok) {
        return { ok: false, status: 422, json: async () => ({ message: "unprocessable" }) };
      }
      return res;
    }
    return fetch0(url, opts);
  };
  const client = creerClientGithub({
    owner: "exemple",
    repo: "proto-test",
    jeton: "demo",
    fetchImpl,
  });
  const { data } = await client.sauverStatuts(
    "data/statuts.json",
    { "exemple-4": { statut: "visite", favori: false, maj: "2026-12-01T18:30:00-05:00", par: "Guy" } },
    "mise à jour"
  );
  assert(data["exemple-4"].statut === "visite", "422 : l’ajout local survit à la reprise");
  assert(data["exemple-1"].statut === "choisi", "422 : la version distante concurrente est fusionnée");
}

console.log("4) Classement des erreurs de jeton (401 / 403 / 404)");
const msg401 = messageErreurJeton({ statut: 401 });
const msg403 = messageErreurJeton({ statut: 403 });
const msg404 = messageErreurJeton({ statut: 404 });
assert(msg401.includes("Jeton invalide ou expiré") && msg401.includes("1er mars 2027"), "401 : message d’expiration");
assert(msg401.includes("code QR") && msg401.includes("Réglages"), "401 : indique QR ou Réglages");
assert(msg403 === "Le jeton n’a pas accès au dépôt de données.", "403 : pas d’accès au dépôt");
assert(msg404 === msg403, "404 : même message que 403");
assert(messageErreurJeton({ statut: 500 }) === "", "500 : pas un message de jeton");
assert(messageErreurJeton({ statut: 0 }) === "" && messageErreurJeton(null) === "" && messageErreurJeton(new Error("réseau")) === "", "erreur réseau ou vide : pas un message de jeton");
assert(!msg401.includes("github_pat_") && !msg401.includes("ghp_") && !msg403.includes("github_pat_"), "aucun jeton dans les messages");

{
  const fetchImpl = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ message: "Bad credentials" }),
  });
  const client = creerClientGithub({ owner: "exemple", repo: "proto-test", jeton: "demo", fetchImpl });
  let statut = null;
  try {
    await client.lire("data/recherches.json", { erreurSiAbsent: true });
  } catch (err) {
    statut = err.statut;
  }
  assert(statut === 401, "lire() pose err.statut = 401");
  assert(messageErreurJeton({ statut }).includes("invalide ou expiré"), "le classement suit err.statut de lire()");
}

{
  const fetchImpl = async () => ({
    ok: false,
    status: 404,
    json: async () => ({ message: "Not Found" }),
  });
  const client = creerClientGithub({ owner: "exemple", repo: "proto-test", jeton: "demo", fetchImpl });
  const sans = await client.lire("data/statuts.json");
  assert(sans.existe === false, "404 sans option : fichier considéré absent");
  let statut = null;
  try {
    await client.lire("data/recherches.json", { erreurSiAbsent: true });
  } catch (err) {
    statut = err.statut;
  }
  assert(statut === 404, "404 avec erreurSiAbsent : err.statut = 404");
}

console.log("");
console.log(`${reussis} réussis, ${echoues} échec(s)`);
if (echoues) process.exit(1);
