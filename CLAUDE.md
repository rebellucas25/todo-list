# To-Do list — web app installable (PWA)

Petite liste de tâches en blocs de couleur, pensée pour le téléphone (Android Samsung, Chrome).
Elle est installée comme une app depuis GitHub Pages et fonctionne hors ligne.
Les données restent **sur l'appareil** (`localStorage`) : pas de serveur, pas de compte.

- En ligne : https://rebellucas25.github.io/todo-list/
- Dépôt : `rebellucas25/todo-list` (public), branche `main`, racine publiée par GitHub Pages.
- L'utilisateur parle **français** et n'est pas programmeur : répondre en français, avec des explications simples.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de la page : en-tête, liste `#list`, message vide, numéro de version, barre d'ajout, toast « Annuler », trois feuilles (couleur, répétition, confirmation d'effacement). |
| `app.js` | Toute la logique, en un seul fichier JS « vanilla » (sans framework ni build). |
| `styles.css` | Tous les styles : palette, cartes, gestes, feuilles, animations. |
| `sw.js` | Service worker : cache hors ligne et mises à jour. |
| `manifest.webmanifest` | Nom, icônes, couleurs, affichage `standalone` en portrait. |
| `icons/` | `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. Même dessin que l'icône de l'en-tête : un bloc-notes blanc à pince rouge, deux crochets verts, sur le vert `#1F6B52`. |
| `.nojekyll` | Demande à GitHub Pages de servir les fichiers tels quels. |
| `.gitignore` | Ignore `.claude/`. |
| `.claude/launch.json` | (Non versionné.) Serveur local `todo` : `python -m http.server 5173`. |

Aucune dépendance, aucun outil de build : on modifie les fichiers et ils sont servis tels quels.
Seule ressource externe : la police **Lexend** (Google Fonts).

### Refaire les icônes

Aucun convertisseur n'est installé sur la machine (ni ImageMagick, ni Inkscape, ni `rsvg-convert`).
Les PNG se refont donc depuis le navigateur : on modifie `icons/icon.svg`, puis, dans la page servie
en local, on dessine le SVG sur un `<canvas>` à la taille voulue et on récupère le PNG.
Un petit serveur Python temporaire qui accepte le `POST` du blob évite de faire transiter les images
en base64. Trois fichiers à regénérer : `icon-192.png` et `icon-512.png` (le dessin remplit environ
68 % du carré) et `icon-maskable-512.png`, plus petit (environ 61 %) et **sans coins arrondis**, pour
qu'Android puisse le découper en rond, en carré arrondi ou en squircle sans rien couper.

Le dessin de l'icône et celui de l'en-tête (`.hero-icon` dans `index.html`) sont les mêmes :
si on change l'un, changer l'autre.

## Architecture de `app.js`

Le fichier est découpé en sections, avec des titres `/* ===== … ===== */` :

1. **Réglages** : constantes (`LONG_PRESS_MS`, `SWIPE_RATIO`, `UNDO_MS`, `STORE_KEY = 'todo.v1'`, 7 couleurs…).
2. **Date** : `now()` et `dayKey()`. Le paramètre `?today=AAAA-MM-JJ` simule une autre date pour les tests. Dans ce cas, le service worker n'est pas enregistré.
3. **Données** : `state`, `load()`, `save()` et `normalizeOrder()`. Les tâches à faire viennent toujours avant les tâches rayées. `markDone()` et `markUndone()` retiennent la place d'origine dans `prevIndex`.
4. **Récurrences** : `ruleMatches()` et `ruleLabel()`.
5. **Eau** : tâche spéciale et `runDailyMaintenance()` (voir plus bas).
6. **Annuler** : `remember()` prend un instantané JSON de `state`, et `showToast(texte, instantané)` affiche le bouton « Annuler » pendant 5 s.
7. **Affichage** : `render()` reconstruit toute la liste à chaque changement. `renderTask()`, `drawStrikes()` dessinent des traits SVG « à la main », un par ligne. `renderAnimated()` fait glisser les cartes vers leur nouvelle place (animation FLIP).
8. **Actions** : `addTask`, `toggleDone`, `deleteTask`, `moveTask`, `setWater`, `toggleWater`.
9. **Modifier le texte** : `startEdit(li, x, y)` ouvre un `<textarea>` qui grandit tout seul, avec le curseur à l'endroit touché (`caretOffsetAt`).
10. **Gestes** : Pointer Events sur `#list` (glisser, appui long, déplacement avec défilement automatique).
11. **Boutons des tâches** : un seul `click` sur `#list` qui répartit vers le rond d'eau, le numéro (couleur) ou l'étiquette de répétition.
12. **Feuilles** : fenêtres du bas (`openSheet` / `closeSheet`). Toucher le fond les ferme.
13. **Ajout** : l'envoi du formulaire `#composer` appelle `addTask` avec la répétition en attente.
14. **Démarrage** : `normalizeOrder()`, `runDailyMaintenance()`, `render()`, puis les écouteurs d'entretien, `navigator.storage.persist()` et l'enregistrement du service worker.

Les traits de rature sont retracés quand la police finit de charger et quand la fenêtre change de taille (jamais pendant un déplacement).
`navigator.storage.persist()` demande au navigateur de ne pas effacer `localStorage` tout seul : c'est ce qui permet aux tâches de survivre à une réinstallation du raccourci.

### Modèle de données (`localStorage['todo.v1']`)

```js
state = {
  tasks: [{ id, text, color /*0-6*/, done, doneAt, createdAt,
            templateId? /*si répétée*/, kind?: 'water', progress? /*litres*/, prevIndex? }],
  templates: [{ id, text, color, rule, lastGenerated /*'AAAA-MM-JJ'*/, kind?: 'water' }],
  nextColor: 0,   // prochaine couleur donnée à une nouvelle tâche (tourne de 0 à 6)
}
rule = { type: 'daily' } | { type: 'weekly', days: [0-6] /*0 = dimanche*/ } | { type: 'monthly', day: 1-31 }
```

Ne pas changer `STORE_KEY` ni renommer des champs sans migration dans `load()` : les tâches de l'utilisateur sont stockées sur son téléphone.

### Entretien quotidien (`runDailyMaintenance`)

Il est lancé au démarrage, au retour sur l'app (`visibilitychange`, `focus`) et chaque minute, mais jamais pendant un déplacement :
- les tâches rayées **avant aujourd'hui** disparaissent ;
- chaque modèle répété prévu aujourd'hui crée sa tâche, sans doublon s'il en reste une non rayée ;
- l'eau repart à zéro : la carte d'hier est retirée et une neuve est mise **en haut**.

## Fonctionnalités en place

- **Ajouter** une tâche avec la barre du bas. Chaque nouvelle tâche reçoit la couleur suivante parmi 7.
- **Numéros de priorité** : seules les tâches à faire sont numérotées. Les tâches rayées et l'eau n'ont pas de numéro.
- **Glisser à droite** : rayer ou remettre. La tâche rayée descend dans « Fait aujourd'hui (n) », avec un trait par ligne de texte. Une fois remise, elle reprend sa place.
- **Glisser à gauche** : la carte revient à sa place et une feuille demande **« Effacer cette tâche ? »** (Garder / Effacer en rouge). Toucher le fond revient à garder. Après l'effacement, le bouton « Annuler » reste disponible.
- **Appui long (800 ms)** : déplacer la tâche, avec défilement automatique près des bords et vibration.
- **Toucher le texte** : modifier dans une boîte de plusieurs lignes, avec le curseur sur le mot touché. « Entrée » valide sans créer de nouvelle ligne (gestion de `keydown`, `beforeinput` et `input` pour les claviers Android). Toucher ailleurs enregistre aussi, et Échap annule.
- **Toucher le numéro** : choisir la couleur. Pour une tâche répétée, le modèle change aussi.
- **Répétition** : bouton ↻ dans la barre (avant d'ajouter), ou étiquette « ↻ chaque jour / la semaine / lun-mer / le 15… » sur la tâche pour la modifier ou l'**arrêter** (la tâche du jour devient alors normale).
- **Eau** : le bouton bouteille active ou arrête une carte spéciale en haut, avec 3 ronds « 1 L » à remplir (« x L sur 3 »). Elle est rayée à 3 L et revient chaque jour.
- **Annuler** pendant 5 s après chaque action importante.
- **Compteur** dans l'en-tête : « x sur y faites » ou « Tout est fait ».
- **Hors ligne** et installable. Le numéro **« version N »** est affiché en petit sous la liste.

## Conventions

- **Tout en français** : textes de l'interface, commentaires du code et messages de commit.
- JS vanilla en `'use strict'`, sans module ni dépendance. On garde un seul `app.js` découpé en sections commentées.
- Les données passent toujours par `state` → `save()` → `render()`. Une action annulable prend `const snap = remember()` **avant** de modifier, puis appelle `showToast(…, snap)`.
- Les nouvelles fenêtres suivent le modèle `.sheet-backdrop` > `.sheet` dans `index.html`, avec les boutons `.sheet-actions` (`.ghost`, `.primary`, `.danger`).
- Couleurs des tâches : classes `.c0` à `.c6` qui définissent `--bg` et `--accent`. Les couleurs générales sont dans `:root`.
- Accessibilité : `aria-label` en français sur les boutons-icônes, et `prefers-reduced-motion` coupe les animations.
- Petits retours tactiles avec `buzz(ms)` (vibration).

## Tester

- Lancer le serveur `todo` de `.claude/launch.json`, puis ouvrir http://localhost:5173 en taille téléphone (375 × 812).
- `?today=2026-12-25` simule un autre jour, pour tester les répétitions et l'entretien de minuit.
- Effacer `localStorage` après les tests pour ne pas garder de fausses tâches.

## Mettre en ligne une modification

1. Augmenter `VERSION` dans `sw.js` (`'todo-vN'`) **et** le texte `version N` dans `index.html` (`.app-version`). Les deux doivent rester identiques ; on en est à la **version 8**. L'utilisateur lit ce numéro sur son téléphone pour vérifier qu'il a bien reçu la mise à jour.
2. Faire un commit sur `main`, puis `git push`. GitHub Pages republie en moins d'une minute. On peut vérifier avec `curl https://rebellucas25.github.io/todo-list/sw.js`.
3. Sur le téléphone, fermer complètement l'app puis la rouvrir. Elle se recharge toute seule quand le nouveau service worker prend la main (`controllerchange`).

Le service worker récupère les fichiers avec `cache: 'no-cache'` (réseau d'abord) et installe avec `cache: 'reload'`. Sans cela, GitHub Pages (`max-age=600`) laissait le téléphone sur une vieille copie pendant 10 minutes. Si on ajoute un fichier à l'app, il faut aussi l'ajouter à `APP_FILES` dans `sw.js`.

**Cas particulier de l'icône.** Une nouvelle icône arrive bien dans l'app, mais Android garde l'ancienne image sur l'écran d'accueil : le raccourci (WebAPK) est figé à l'installation. Il faut le désinstaller puis réinstaller depuis Chrome (menu ⋮ → « Ajouter à l'écran d'accueil »). Les tâches ne sont pas perdues : elles vivent dans le `localStorage` de Chrome pour ce domaine, pas dans le raccourci. Pour s'en assurer avant de désinstaller, ouvrir le site dans un onglet Chrome ordinaire : si les tâches s'y affichent, elles survivront.
