/**
 * Synchro des statuts via l’API REST GitHub Contents.
 * Fusion par id (le plus récent selon « maj » l’emporte ; en cas d’égalité, l’entrée locale gagne).
 * Conflit 409/422 : relire, fusionner, réécrire.
 * Le client accepte un fetch de substitution (tests avec faux serveur).
 */

export const STATUTS_SUGGERES = [
  { code: "nouveau", libelle: "Nouveau" },
  { code: "a_visiter", libelle: "À visiter" },
  { code: "visite", libelle: "Visité" },
  { code: "rejete", libelle: "Rejeté" },
  { code: "choisi", libelle: "Choisi" },
];

export function configGithubPrete(cfg) {
  return Boolean(cfg && String(cfg.GITHUB_OWNER || "").trim() && String(cfg.GITHUB_REPO || "").trim());
}

/** Message clair selon le code HTTP, sans jamais reprendre le jeton. Chaîne vide si ce n’est pas un cas d’accès. */
export function messageErreurJeton(err) {
  const statut = err && err.statut;
  if (statut === 401) {
    return "Jeton invalide ou expiré (le jeton logement-mtl expire le 1er mars 2027). Rescanne le code QR ou entre un nouveau jeton dans Réglages.";
  }
  if (statut === 403 || statut === 404) {
    return "Le jeton n’a pas accès au dépôt de données.";
  }
  return "";
}

export function fusionnerStatuts(locaux, distants) {
  const out = { ...(distants && typeof distants === "object" ? distants : {}) };
  for (const [id, rec] of Object.entries(locaux && typeof locaux === "object" ? locaux : {})) {
    if (!rec || typeof rec !== "object") continue;
    const autre = out[id];
    if (!autre || plusRecentOuEgal(rec.maj, autre.maj)) {
      out[id] = { ...rec };
    }
  }
  return out;
}

function plusRecentOuEgal(a, b) {
  if (!a && !b) return true;
  if (!a) return false;
  if (!b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) && Number.isNaN(tb)) return true;
  if (Number.isNaN(ta)) return false;
  if (Number.isNaN(tb)) return true;
  return ta >= tb;
}

export function encoderBase64Utf8(texte) {
  const octets = new TextEncoder().encode(texte);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(octets).toString("base64");
  }
  let binaire = "";
  octets.forEach((o) => {
    binaire += String.fromCharCode(o);
  });
  return btoa(binaire);
}

export function decoderBase64Utf8(b64) {
  const propre = String(b64 || "").replace(/\s/g, "");
  if (typeof Buffer !== "undefined") {
    return Buffer.from(propre, "base64").toString("utf8");
  }
  const binaire = atob(propre);
  const octets = Uint8Array.from(binaire, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(octets);
}

export function creerClientGithub({ owner, repo, branch = "main", jeton, fetchImpl }) {
  const lancer = fetchImpl || fetch;
  const racine = `https://api.github.com/repos/${owner}/${repo}/contents`;
  const entetes = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (jeton) entetes.Authorization = `Bearer ${jeton}`;

  async function lire(chemin, opts = {}) {
    const url = `${racine}/${chemin.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`;
    const res = await lancer(url, { headers: entetes });
    if (res.status === 404) {
      if (opts.erreurSiAbsent) {
        const detail = await lireMessage(res);
        const err = new Error(`Lecture GitHub 404${detail ? ` : ${detail}` : ""}`);
        err.statut = 404;
        throw err;
      }
      return { existe: false, sha: null, data: {} };
    }
    if (!res.ok) {
      const detail = await lireMessage(res);
      const err = new Error(`Lecture GitHub ${res.status}${detail ? ` : ${detail}` : ""}`);
      err.statut = res.status;
      throw err;
    }
    const json = await res.json();
    const texte = decoderBase64Utf8(json.content || "");
    let data = {};
    if (texte.trim()) {
      data = JSON.parse(texte);
    }
    return { existe: true, sha: json.sha, data };
  }

  async function ecrire(chemin, data, sha, message) {
    const url = `${racine}/${chemin.split("/").map(encodeURIComponent).join("/")}`;
    const corps = {
      message,
      content: encoderBase64Utf8(`${JSON.stringify(data, null, 2)}\n`),
      branch,
    };
    if (sha) corps.sha = sha;
    const res = await lancer(url, {
      method: "PUT",
      headers: { ...entetes, "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    return res;
  }

  /**
   * GET, fusion, PUT. Si 409 ou 422 : relire, fusionner, PUT à nouveau (une reprise).
   */
  async function sauverStatuts(chemin, locaux, message) {
    let { sha, data: distants, existe } = await lire(chemin);
    let fusion = fusionnerStatuts(locaux, existe ? distants : {});
    let res = await ecrire(chemin, fusion, sha, message);
    if (res.status === 409 || res.status === 422) {
      const nouvel = await lire(chemin);
      fusion = fusionnerStatuts(fusion, nouvel.existe ? nouvel.data : {});
      res = await ecrire(chemin, fusion, nouvel.sha, `${message} (reprise après conflit)`);
    }
    if (!res.ok) {
      const detail = await lireMessage(res);
      const err = new Error(`Écriture GitHub ${res.status}${detail ? ` : ${detail}` : ""}`);
      err.statut = res.status;
      throw err;
    }
    const sauve = await res.json().catch(() => ({}));
    return { data: fusion, sha: (sauve.content && sauve.content.sha) || null };
  }

  return { lire, ecrire, sauverStatuts };
}

async function lireMessage(res) {
  try {
    const j = await res.json();
    return j && j.message ? String(j.message) : "";
  } catch {
    return "";
  }
}
