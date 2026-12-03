# Atelier des cartes

Transforme des illustrations en cartes animées, image par image, avec une revue à chaque étape.

## Application Windows

Ouvrir **Atelier des cartes** depuis le menu Démarrer. **Fichier → Importer des images** copie les
illustrations dans le dossier surveillé. Le menu ouvre les dossiers dans l’Explorateur et permet
de choisir une paire entrée/sortie existante pour reprendre un atelier. Le choix est mémorisé.

**Fichier → Importer un dossier v2** accepte une carte (`pieces.json`, `rig.json`, `plan.json`,
`controle.json`, `image.jpg` et `masques/`) ou un dossier de cartes. La commande **Comparer un
dossier v2** ajoute aussi la passe actuelle sur les mêmes images. Dans la galerie, activer
**Comparer les versions**. Les deux sorties restent dans la file et peuvent être ouvertes
indépendamment. Le diagnostic v2 est visible dans **Contrôles**.

En ligne de commande, ajouter `--import-v2 <dossier>` et, pour une comparaison, `--comparer` aux
arguments du serveur. L’import ajoute les fichiers à l’entrée. Le serveur les traite ensuite.

Dans **Découpe**, **Enregistrer** sauvegarde les masques puis place la reconstruction dans la
file. Pendant ce calcul, une autre carte peut être ouverte. Un calcul interrompu reprend au
redémarrage. En cas d’erreur, **Refaire** relance la reconstruction avec les masques sauvegardés.
Une carte validée ou rejetée peut aussi être refaite : sa source archivée revient dans l’entrée.
L’ordre des pièces choisi dans Découpe est conservé à la reconstruction, même entre tags différents.

Les dossiers par défaut sont `%LOCALAPPDATA%\Achievers\Atelier\entree` et
`%LOCALAPPDATA%\Achievers\Atelier\sortie`. Le moteur démarre et s’arrête avec la fenêtre.
La fermeture demande confirmation si des retouches attendent d’être enregistrées.

Pour (ré)installer la version Windows x64 depuis le dépôt, fermer l’application et lancer
depuis la racine du dépôt avec le SDK .NET 10 installé.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/atelier/desktop/Installer.ps1
```

Le programme embarque son runtime .NET et utilise WebView2 Runtime pour dessiner les cartes dans sa
fenêtre. Il utilise l’environnement Python des cartes existant sous `~/.venvs/cards`. La variable
`ACHIEVERS_ATELIER_PYTHON` permet d’indiquer un autre `python.exe`. Le journal du moteur se trouve
dans `%LOCALAPPDATA%\Achievers\Atelier\moteur.log`.

## Serveur de développement

```powershell
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -I tools/atelier/server.py --entree D:\cartes\entree --sortie D:\cartes\sortie
```

L'atelier s'ouvre sur http://localhost:8765. Déposer des images dans le dossier d'entrée : elles entrent
dans la file et passent par la découpe automatique, une à la fois, pendant qu'on revoit les précédentes.

## Galerie

http://localhost:8765/galerie (lien « Galerie » en haut de l'atelier) montre toutes les cartes prêtes
de la sortie, animées par le moteur partagé : Relief ou Vivante, effets ou non, parallaxe au survol.
Quand le dépôt a une carte faite main du même nom (`static/_proto/<nom>`), elle s'affiche à côté pour
comparer. Seules les cartes visibles tournent. « ouvrir dans l'atelier » ouvre la carte à retoucher.

## La file

| État       | Sens                                                                     |
| ---------- | ------------------------------------------------------------------------ |
| en attente | L'image attend la passe automatique.                                     |
| en cours   | Détection, découpe et reconstruction du décor.                           |
| à revoir   | La carte est prête à être vérifiée et retouchée.                         |
| validée    | L'image part dans `<entrée>/traitées`. La carte reste dans la sortie.    |
| rejetée    | L'image part dans `<entrée>/rejetées`.                                   |
| erreur     | La passe a échoué ; le message s'affiche au survol. « Refaire » relance. |

Valider ou rejeter ouvre directement la carte suivante à revoir. L'état est gardé dans
`<sortie>/queue.json` : on peut fermer et relancer l'atelier.

## La passe automatique

1. **Cadrage** au format de la carte (460:215), sujet centré ou à droite ; miroir si le sujet est à gauche.
   La fenêtre garde 24 px de réserve sur les côtés et 8 px en hauteur : le décor bouge de 24 × 6 px
   sous le pointeur. Une fenêtre déplacée à la main y est ramenée à la reconstruction.
2. **Pièces** : chaque personnage et chaque créature détectés, le contour affiné par SAM ; ce qui
   reste du sujet détouré (BiRefNet) devient une pièce de plus. YOLO, entraîné sur des photos, rate
   la plupart des personnages d'illustration (deux nains sur trois à Deep Rock) : OWLv2, guidé par du
   texte (« a character », « a warrior », « a creature »…), les trouve sur des tuiles carrées. Un
   personnage resté dans le décor se déformerait avec lui, bras et corps séparés.
3. **Parallaxe** (profondeur estimée par Depth Anything V2) : le décor reste d'un seul tenant et se
   déforme à grande échelle (profondeur lissée sur environ 80 px) : le bas proche avance, le haut
   lointain recule, sans coupe ni bloc détaché. Un sujet posé prend exactement la profondeur du
   décor sous ses pieds (la ligne la plus basse où sa silhouette garde 30 % de sa largeur : une
   traînée fine sous les bottes n'en est pas), et le décor autour de lui est ancré à cette
   profondeur, puis rejoint le reste sur une centaine de pixels : ses deux pieds et le rocher qui
   le porte bougent d'un bloc avec lui, un sujet en vol garde la sienne, des sujets qui se touchent partagent la
   même : entre −24 px (le fond) et +22 px (le premier plan), la profondeur recalée sur ce que
   montre la carte (le plus lointain visible à 0, le plus proche à 1). Un plan peint à la main (tag
   `décor-proche`) bouge d'un bloc et porte ce qui repose dessus. Une image en panneaux (collage,
   comme Deadlock) reste plate. Ont été essayés puis abandonnés : un plan coupé sur une ligne de
   niveau (une ligne droite en plein milieu d'une pente), une déformation suivant la profondeur
   fine (des bouts de rocher détachés de leur bloc), des plans automatiques tracés par GrabCut
   (toujours une coupe au milieu d'une surface continue).
4. **Décor** refait sous les pièces seulement (4 px de marge) : LaMa sur la matière, membrane sur un
   aplat, mélangés point par point. Un modèle de diffusion (DreamShaper 8 Inpainting) repeint ensuite
   la bande de 48 px proche des bords, la seule que la parallaxe découvre. SDXL Inpainting donnait à
   peine mieux mais mettait cinq minutes par zone sur 6 Go ; au cœur d'un grand trou, tout modèle
   invente (un chat sur Sekiro) là où rien ne se voit.
5. **Carte** au format du moteur partagé (`scene.json`, calques, `full.jpg`, master), et les contrôles
   (raccord du décor, recomposition, poids).
6. **Effets du moteur**, marqués `auto` : la lumière du décor qui respire (`mist`), des braises
   au-dessus d'un feu, un halo sur une lueur, et des poussières qui dégagent le haut des personnages.
7. **Rig de départ** : YOLO propose les articulations des personnages. Pour une créature ou une pose
   mal reconnue, l'atelier place trois os le long de la silhouette. Vérifier les pivots sur l'image.

## Onglet Découpe

- **Masques** : chaque pièce a sa couleur. Pinceau (B) et gomme (E) retouchent la pièce choisie ;
  « Exclusif » retire aussi la matière peinte aux autres pièces.
- **SAM** (S) : un clic sur la pièce, Alt+clic hors de la pièce, puis « Découper » remplace la pièce
  choisie, « En nouvelle pièce » en crée une.
- **Cadrage** (F) : déplacer la fenêtre de la carte. La case Miroir retourne la carte.
- **Pièces** : nom, tag (personnage, tête, bras, aile, arme…), plan, ordre de superposition, suppression.
- **Plan** (parallaxe) : `auto` suit la profondeur estimée (affichée), `décor` colle au fond,
  `devant` au premier plan.
- **Décor seul** montre le décor reconstruit, **Carte** la carte animée par le moteur (Relief, Vivante,
  effets).
- **Enregistrer** (Ctrl+S) refait la carte à partir des masques retouchés. Ctrl+Z annule.

## Onglet VFX

La carte tourne en grand, effets compris ; l'atelier tient l'horloge.

- **Lecture / Pause** (Espace) et le curseur d'instant : juger un effet en mouvement, puis
  l'arrêter image par image.
- **Cadres** : la boîte de chaque effet. Cliquer en choisit un (le plus petit sous le pointeur).
  Glisser déplace, un coin agrandit, le rond tourne (Maj : par 15°). Suppr l'enlève.
- **Effets** : afficher ou cacher, renommer, enlever ; « Ajouter » pose un effet du catalogue
  (poussière, braises, neige, bulles, brouillard, feu, flamme, fumée, halo, lumière, reflet,
  étincelles, bouffée) derrière le premier personnage.
- **Réglages** de l'effet choisi : plan (derrière quel calque), position, et tous ses paramètres
  (nombres, couleurs, mélange ; le reste en JSON). Le moteur les lit à chaque image.
- **Matières peintes** : le `flow` de chaque calque (feu, feu dessiné, fumée, brume, lueur, eau,
  portail, ou immobile). Un feu ou une lueur peints ne sont pas détectés (les essais prenaient des
  cheveux ou un ciel orange pour du feu) : les découper avec SAM dans Découpe, tag `effet`, puis
  choisir leur matière ici.
- **Refaire l'automatique** remplace les effets `auto` et garde ceux ajoutés à la main.
- **Enregistrer** (Ctrl+S) écrit `scene.json` sans refaire la découpe. Changer d'onglet enregistre.

Dans le moteur, `place` (`x`, `y`, `angle`, `scale`) transforme n'importe quel effet autour du
centre de sa boîte (`effectBounds`) ; `off` l'éteint sans l'ôter.

## Onglet Animation

- **Os (O)** fige la caméra, la boucle et les VFX. Choisir un os puis faire varier **Tester l’angle**
  pour vérifier le mouvement dans le rendu du moteur. Contrôler le raccord au repos, à mi-course
  et à l'angle maximal du geste. L'angle d'essai reste temporaire.
- Pour corriger le squelette, déplacer ses points sur la carte ou éditer leurs coordonnées.
  **Ajouter un os** demande de choisir une pièce, puis de cliquer l'articulation et l'extrémité.
  Si un os de la même pièce est sélectionné, il devient le parent. Le parent et le nom se règlent
  dans le panneau. Supprimer un os rattache ses enfants à son parent.
- **Enregistrer** recalcule les poids des pièces dont la géométrie du rig a changé. Faire ces
  corrections avant de peindre les poids. Un simple recadrage conserve les poids déjà peints.
- **Poids (P)** montre l'influence de l'os sélectionné au repos. Glisser pour l'augmenter, ou
  utiliser Alt ou le clic droit pour la réduire.
- **+ Accent** ajoute un geste ponctuel à la boucle. Régler son début, son sommet, son maintien
  et sa fin, puis l'angle et le déplacement au sommet.
- **Boucle** rejoue les mouvements enregistrés et les retouches en cours. Espace met en pause,
  le curseur choisit l'instant. Comparer avec et sans parallaxe, puis avec les VFX.
- **Ce qui ne plie pas** : la tête et le torse (le quadrilatère épaules-hanches) appartiennent
  entièrement à leur os. Un bras qui passe devant le torse n'emporte pas le torse.
- **Grands gestes** : le skinning suit proprement un mouvement de quelques degrés. Au-delà, un
  membre qui bouge dévoile ce qu'il cachait, et l'image ne le contient pas. Découper le membre ou
  l'arme à part dans Découpe (tag `bras`, `arme`, `jambe`, `tête`…) : la matière est refaite
  dessous, et la pièce suit l'os le plus proche de son porteur d'un bloc, sans aucune déformation.
  **Pièces rattachées**, en bas de la liste des os, montre et change cet os.
- **Mesurer l'étirement** échantillonne la boucle. Examiner aussi les visages, les accessoires
  et les appuis dans le rendu. Changer d'onglet ou de carte enregistre les retouches d'animation.

## Organisation du moteur

| Module             | Responsabilité                                                            |
| ------------------ | ------------------------------------------------------------------------- |
| `server.py`        | Arguments, lancement du serveur local et liaison avec la fenêtre Windows. |
| `http_api.py`      | Routes HTTP, session de l’application et fichiers servis.                 |
| `work_queue.py`    | File persistante, réservation des tâches, reprise et archivage.           |
| `processing.py`    | Exécution des préparations, imports v2 et reconstructions.                |
| `workshop.py`      | Validation et sauvegarde des projets et masques.                          |
| `project_store.py` | Format des projets et écritures atomiques.                                |
| `parallax.py`      | Cadrage, profondeur, plans et appuis des pièces.                          |
| `pipeline.py`      | Orchestration de la fabrication d’une carte.                              |

Les URL et le format des dossiers existants restent identiques. Les fonctions historiques de
`pipeline.py` utilisées par les scripts de fabrication restent disponibles. La file peut se
charger sans FastAPI ni modèle ; ses instantanés ne permettent pas de modifier son état interne.

Les tests utilisent l’environnement Python des cartes avec `httpx`. Ils vérifient les contrats
HTTP, les sauvegardes, les reprises et deux scènes de référence, sans lancer les modèles IA :

```powershell
rtk proxy "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -B -I -m unittest discover -s tools/atelier -p "test_*.py"
```

## Pré-requis

L'environnement Python des cartes (`~/.venvs/cards`) avec rembg, simple-lama-inpainting, pymatting,
OpenCV, SciPy, ultralytics, transformers, diffusers, accelerate, FastAPI et uvicorn. Les modèles se
téléchargent au premier lancement.

Avec une carte NVIDIA, installer les versions CUDA de PyTorch et d'ONNX Runtime : une image passe
alors en moins d'une minute au lieu de six.

```powershell
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu130
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -m pip uninstall -y onnxruntime
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -m pip install onnxruntime-gpu
```

Une carte de 6 Go ne tient pas tous les modèles à la fois : chaque étape libère le sien
(`card_kit.release`), sinon la mémoire déborde et tout ralentit vingt fois.
