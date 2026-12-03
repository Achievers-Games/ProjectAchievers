# Cartes animées

Avant de créer ou de retoucher une carte, lire intégralement `static/_proto/WORKFLOW-CREATION.md`. Pour un nouveau jeu, préparer Relief, Vivante et Mythique ensemble et vérifier chaque articulation dans le rendu sans VFX avant de valider la scène. Suivre la procédure de vérification du document avant de livrer. Consigner dedans les nouvelles règles de fabrication validées pendant le travail.

## Cadres d’avatar

Le prototype **Éclipse** (`static/avatar-frames/eclipse/`) a été retenu par l’utilisateur et doit être conservé pour une autre saison. Ne pas le remplacer par les essais de la saison « Finish Them ». Les décisions et emplacements sont conservés dans `static/avatar-frames/catalogue.json`.

Pour « Finish Them », direction demandée : un harpon à chaîne lancé de droite à gauche ramène l’avatar au centre ; deux chaînes diagonales se tendent ensuite en croix sur le portrait. Les chaînes constituent l’habillage, sans anneau décoratif ajouté.

L’avatar doit rester invisible au départ : le harpon part le chercher très loin hors champ à gauche et le ramène brutalement au centre. À l’arrivée, faire trembler le portrait comme après un choc contre un mur, puis verrouiller rapidement les deux diagonales avec des étincelles.

Les diagonales se posent distinctement l’une après l’autre. Après le verrouillage, leurs maillons doivent continuer à défiler comme une traction permanente, tout en gardant les points d’ancrage fixes.

La version animée Scorpion a été retenue par l’utilisateur le 2 décembre 2026. La conserver. Sa variante fixe est fabriquée séparément dans `static/avatar-frames/scorpion-static/` : une chaîne ondulée autour du portrait, avec le harpon intégré au contour.

Dans le site, afficher l’animation à travers une fenêtre carrée de 122 % de la taille du portrait (11 % de marge par côté), et réserver cette marge dans la mise en page. Le trajet complet du harpon reste hors champ : aucune chaîne ni étincelle ne doit sortir de cette fenêtre ou empiéter sur les pseudos. La page locale `/dev/cadres-avatar` permet de vérifier le profil, les listes et le mobile avec le composant `Avatar` du site.

Récompenses de la saison Finish Them : **100 points → titre « Premier sang » (`first-blood`)**, **500 points → `scorpion-static`**, **2 000 points → `scorpion` uniquement**. Le titre remplace le badge annoncé à 100 points ; aucun titre n’est annoncé à 2 000 points. Les titres (`UserTitle`) et cadres débloqués restent acquis et se choisissent dans Mon compte ; leur attribution ne doit pas remplacer automatiquement l’apparence équipée. Le titre choisi s’affiche sous le pseudo dans le profil.

La récompense de l’objectif commun Finish Them est la bannière animée **Finish Them** (`static/season-banners/finish-them-arena/`, composant `FinishThemBanner`). Version retenue sans chaînes : deux portes s’ouvrent une seule fois, puis les braises et la brume bouclent calmement. Le rendu réduit les animations à une arène ouverte fixe. Tous les contributeurs ayant marqué des points, profils privés compris, la gagnent lorsque l’objectif est atteint. Le gain est permanent (`UserBanner`) et ne change pas la bannière équipée ; le choix se fait dans `/compte/fond?cible=banniere`.

L’annonce d’ouverture Finish Them présente les paliers et la bannière coop, avec un lien `/saison`. Elle est limitée à la saison active et sa fermeture est mémorisée par saison et compte dans le navigateur, visiteurs compris ; attendre la fermeture des autres fenêtres modales avant de l’afficher.

Le survol du cadre Scorpion (marge comprise) ou d’une bannière Finish Them relance son introduction complète, puis reprend la boucle. Déclencher à l’entrée du pointeur, sans redémarrer à chaque mouvement interne. La bannière garde ses clics traversants ; écouter son conteneur visible, ou un ancêtre `data-banner-replay` si une légende la recouvre. Respecter les animations réduites et ignorer les entrées de pointeur tactile.
