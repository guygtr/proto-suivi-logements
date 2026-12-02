# Suivi logements

Site partagé pour suivre une recherche de logements à Montréal (Guy, sa conjointe et sa fille).

Ce dépôt est **public** et ne contient **que le code du site**. Il n’y a ici **aucune annonce réelle**, aucun statut, aucun jeton.

Les vraies listes et les statuts communs vivent dans le dépôt **privé** `proto-suivi-logements-donnees`. Le site les lit et les écrit via l’API GitHub, avec un jeton que chaque personne colle dans Réglages (enregistré seulement dans le navigateur de son appareil).

**Les annonces ne doivent pas devenir publiques sans le OK de Guy.** Ne mets pas `recherches.json` ni `statuts.json` dans ce dépôt.

Site : [https://guygtr.github.io/proto-suivi-logements/](https://guygtr.github.io/proto-suivi-logements/)

Sans jeton, le site montre seulement des **exemples fictifs** clairement étiquetés, et un bandeau « non synchronisé ».

## Lancer en local

Dans ce dossier :

```bash
python3 -m http.server 8080
```

Ouvrir [http://127.0.0.1:8080/](http://127.0.0.1:8080/). Un simple double-clic sur `index.html` ne suffit pas.

## Créer un jeton (pour Guy)

Le jeton donne accès seulement au dépôt privé des données, et il doit avoir une date d’expiration.

1. Va sur GitHub, connecté avec le compte **guygtr**.
2. Clique sur ta photo, puis **Settings**.
3. Tout en bas du menu de gauche, **Developer settings**.
4. **Personal access tokens**, puis **Fine-grained tokens**.
5. **Generate new token**.
6. Donne un nom clair, par exemple « Suivi logements — Guy ».
7. Choisis une **date d’expiration**.
8. Sous **Repository access**, choisis **Only select repositories**, puis le dépôt `proto-suivi-logements-donnees` seulement.
9. Sous **Permissions**, ouvre **Repository permissions**, et mets **Contents** à **Read and write**. La permission **Metadata** en lecture est ajoutée automatiquement.
10. Génère le jeton, copie-le, puis ouvre le site, clique **Réglages**, entre ton prénom, colle le jeton et enregistre. Tu peux ensuite utiliser **Oublier le jeton** sur cet appareil.

**Ne colle jamais le jeton dans un chat, un courriel ou un fil avec un bot.** Seulement dans Réglages du site, sur ton propre appareil.

## Configurer le jeton avec un code QR

Pour éviter de taper un jeton très long sur un cell, Guy peut montrer un **code QR** en personne. L’autre personne le scanne avec l’appareil photo de son cell, et le site s’ouvre déjà configuré.

Comment ça marche :

- Le QR contient l’adresse du site suivie de `#jeton=` et du jeton (ou `#token=`). Tout ce qui suit le `#` n’est **jamais envoyé** à GitHub ni à un serveur : il reste dans le navigateur.
- Au chargement, le site lit ce fragment et l’**efface aussitôt** de l’adresse (`history.replaceState`), avant tout autre traitement. Le jeton n’est jamais écrit dans la console.
- Si le format est bon (il commence par `github_pat_` ou `ghp_`), le jeton est enregistré dans le même `localStorage` que le panneau Réglages, et un message « Jeton enregistré sur cet appareil » s’affiche. La synchro démarre ensuite normalement.
- Si le format est invalide, le fragment est quand même effacé, rien n’est enregistré et un message d’erreur s’affiche.
- Le bouton **Oublier le jeton** de Réglages l’efface toujours de l’appareil.

Règles à respecter :

- Montre le QR **en personne seulement**. Ne l’envoie **jamais** en photo, en capture, par message, courriel ou chat.
- Le fichier du QR reste hors de ce dépôt, dans un dossier protégé (permissions 600). Ne le mets jamais dans Git.
- Si le QR ou le jeton fuit, **révoque le jeton sur GitHub** (Settings, Developer settings, Fine-grained tokens), puis crée-en un nouveau et génère un nouveau QR.

Générer un QR (localement, rien en ligne) : avec `qrcode` pour Python, encoder `https://guygtr.github.io/proto-suivi-logements/#jeton=` suivi du jeton, et enregistrer le PNG hors du dépôt avec `umask 077`.

## Donner l’accès à sa conjointe et à sa fille

Le plus simple, en principe : les inviter comme collaboratrices du dépôt **privé** (sur GitHub : le dépôt `proto-suivi-logements-donnees`, **Settings**, **Collaborators**, **Add people**). Chacune a besoin d’un compte GitHub, puis chacune créerait son propre jeton fine-grained limité à ce dépôt.

**Ça ne fonctionne souvent pas** pour un dépôt personnel (compte `guygtr`, pas une organisation). Un jeton fine-grained ne peut viser que des ressources dont le propriétaire est la personne qui crée le jeton, ou une organisation dont elle est membre. GitHub indique encore comme limitation (documentation [Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), feuille de route encore ouverte : [github/roadmap#601](https://github.com/github/roadmap/issues/601), état ouvert et en pause au 21 août 2026) qu’un jeton fine-grained **ne permet pas** de contribuer à un dépôt où l’on n’est que collaboratrice externe. La conjointe ou la fille ne pourra donc généralement **pas** choisir `guygtr` comme propriétaire de la ressource, ni cibler `proto-suivi-logements-donnees`.

**Alternative honnête :** Guy crée lui-même, sur son compte, **un jeton par personne** (toujours fine-grained, limité à ce seul dépôt privé, Contents en lecture et écriture, avec une date d’expiration). Il le remet de vive voix ou par un canal sécurisé, **jamais dans un chat**. Chaque personne le colle uniquement dans Réglages du site, sur son propre appareil. Guy peut révoquer un jeton à tout moment dans Developer settings. Comme ces jetons agissent au nom de son compte, une expiration courte est préférable.

Les inviter comme collaboratrices reste utile si elles doivent voir le dépôt sur GitHub, mais ce n’est pas suffisant pour qu’elles créent leur propre jeton fine-grained.

## Fonctionnement

- Un sélecteur **Recherche** en haut de l’onglet Logements permet de n’afficher **qu’une liste à la fois**. La première option est la liste générale **Favoris** (toutes les annonces étoilées, sans doublon, avec la recherche d’origine). Viennent ensuite chaque recherche (titre, date, nombre). Par défaut, c’est la recherche en force, sinon la plus récente. Le choix est mémorisé sur l’appareil ; s’il n’existe plus, on revient au défaut. Les critères de la recherche choisie restent derrière un bouton replié.
- Listes enregistrées (`listes`) : le bloc reste masqué si l’objet est vide. Sinon, chaque liste s’affiche en une ligne (titre et nombre) et se déplie au clic.
- Chaque logement s’affiche d’abord en **ligne courte** : titre, quartier, loyer, type, badges Choix / À vérifier, lien **Annonce**, favori et statut. Un clic sur la ligne ouvre le détail (inclusions, métro, laveuse, notes, coût estimé, adresse, liens Annonce et Google Maps, source, mise à jour). Le lien Annonce, l’étoile et le statut restent utilisables sans ouvrir la fiche. Dans Favoris, une mention discrète indique de quelle recherche vient l’annonce.
- L’étoile ajoute ou retire l’annonce de la liste **Favoris** tout de suite (statuts communs par `id`, synchronisés comme avant). Filtres de statut et tri par loyer s’appliquent à la liste choisie.
- Statuts liés à l’`id` du logement, dans `data/statuts.json` du dépôt privé. En cas d’écriture en même temps (conflit HTTP 409 ou 422), le site relit, fusionne par `id` (la mise à jour la plus récente l’emporte) et réécrit.
- Si le jeton est **invalide ou expiré**, un bandeau le dit clairement (le jeton `logement-mtl` expire le **1er mars 2027**) et rappelle de rescanner le code QR ou d’entrer un nouveau jeton dans Réglages. S’il n’a pas accès au dépôt, le bandeau l’indique aussi. Le jeton n’est jamais affiché.
- Le site n’affiche **aucun revenu**.


## Achats

Un onglet **Achats** affiche la liste d’articles pour emménager, en **ligne courte** (nom, prix, statut) : le détail (pièce, quantité, priorité, notes, sources) s’ouvre au clic. Le menu de statut reste utilisable sans déplier la fiche. Sans jeton, ce sont des **exemples fictifs**. Avec un jeton, le site lit `data/achats.json` dans le dépôt privé et enregistre les statuts communs (à acheter, possède déjà, acheté, reçu en cadeau, pas nécessaire) dans `data/achats-statuts.json`, avec la même fusion en cas d’écriture simultanée.

Les filtres (pièce et statut) affichent un total : `prix_moyen_cad × quantite` pour les articles qui ont un prix, plus le nombre d’articles sans prix (« prix à vérifier »). Ce dépôt public ne contient aucune vraie liste d’achats.

## Tests sans le vrai GitHub

```bash
node tests/test-sync.mjs
node tests/test-recherches.mjs      # sélecteur de recherche et liste Favoris
node tests/test-jeton-qr.mjs        # jeton par fragment (faux jeton bidon)
python3 tests/test-qr-navigateur.py  # navigateur headless, bureau et cell
```
