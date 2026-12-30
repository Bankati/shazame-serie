# U31 — Mesures de performance et d'accessibilité

30 décembre 2026. Lighthouse 13.9.1, profil mobile, serveur de production local (`next build` puis `next start`), vraies données TMDB, PostHog bloqué. Les rapports complets contiennent des captures d'écran : seul ce résumé est versionné (aucune image dans le dépôt).

## JavaScript au premier chargement (compressé, budget 300 Ko)

| Page | Avant | Après |
| --- | --- | --- |
| `/` | 362 Ko | 272 Ko |
| `/identifier` | 351 Ko | 298 Ko |
| `/titre/film/603-matrix` | 325 Ko | 283 Ko |
| `/calendrier` | 321 Ko | 280 Ko |
| `/ma-liste` | 295 Ko | 236 Ko |
| `/connexion` | 279 Ko | 214 Ko |
| `/tarifs` | 273 Ko | 210 Ko |

Compté sur les scripts du HTML. PostHog (101 Ko) et GSAP arrivent après l'affichage.

## Affichage (une mesure par page)

| Page | Réseau | LCP avant | LCP après | Cible |
| --- | --- | --- | --- | --- |
| `/` | 4G | 1,2 s | 1,2 s | < 2,5 s |
| `/identifier` | 4G | 1,2 s | 1,1 s | < 2,5 s |
| Fiche | 4G | 3,2 s | 2,5 s | < 2,5 s, à la limite |
| `/` | 3G | 2,2 s | 2,5 s | |
| `/identifier` | 3G | 1,9 s | 2,0 s | |

CLS : 0. Fiche : le LCP est l'affiche, demandée à 99 ms au lieu de 247 ms et en priorité haute. Une seconde série, sur une machine chargée, donne 3,4 s avant et 4,5 s après (une mesure chacune) : **le gain sur la fiche n'est pas démontré**, à mesurer en préproduction.

## Travail du processeur : comparaison alternée sur l'accueil

Versions servies en même temps, médiane des mesures réussies (2 ou 3 par version) ; indice de puissance de la machine : environ 600.

| Mesure (`/`, 4G) | Avant | Après | Écart |
| --- | --- | --- | --- |
| Travail total du fil principal | 16,2 s | 8,4 s | −48 % |
| Plus longue tâche | 1 807 ms | 618 ms | −66 % |
| Blocage total (TBT) | 4 676 ms | 2 882 ms | −38 % |
| Page interactive (TTI) | 10,1 s | 6,9 s | −32 % |

- `/identifier` et fiche : mesures trop peu nombreuses et trop dispersées, **aucun gain démontré**.
- **« Utilisable en moins de 6 s en 3G » : non atteint ici** si l'on retient le TTI (environ 14 s en 3G, dernière mesure prise avant les deux derniers correctifs). La page est lisible à 2,0–2,5 s. Lighthouse ralentit quatre fois un portable déjà lent : les valeurs absolues sont pessimistes. À trancher sur un vrai téléphone.
- Essayé puis abandonné : une limite `Suspense` par section. Aucun gain mesuré, et React place alors les sections dans des blocs cachés du HTML.

## Accessibilité

- axe-core 4.13.0, règles WCAG 2.2 A et AA et bonnes pratiques, thèmes clair et sombre : 0 violation sur 8 pages.
- Aucun débordement horizontal à 320 et 360 px. Avant, le compteur de quota poussait le bouton du menu hors de l'écran à 360 px (page large de 407 px).
- Clavier : lien d'évitement, identification par description, fenêtre de résultat (focus gardé, Échap), pause des animations.
- **Pas testé** : lecteur d'écran, vrai téléphone, contrastes que axe ne sait pas calculer (textes sur dégradé ou image).

## Refaire les mesures

`npm run build:e2e`, puis `npx playwright test accessibility js-budget`. Lighthouse : onglet du même nom dans Chrome, ou WebPageTest sur l'adresse de préproduction.
