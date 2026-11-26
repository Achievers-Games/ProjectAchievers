# Atelier des cartes

Transforme des illustrations en cartes animées, image par image, avec une revue à chaque étape.

## Application Windows

Ouvrir **Atelier des cartes** depuis le menu Démarrer. **Fichier → Importer des images** copie les
illustrations dans le dossier surveillé. Le menu ouvre les dossiers dans l’Explorateur et permet
de choisir une paire entrée/sortie existante pour reprendre un atelier. Le choix est mémorisé.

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
2. **Pièces** : chaque personnage et chaque créature détectés (YOLO, segmentation d'instances), le
   contour affiné par SAM ; ce qui reste du sujet détouré (BiRefNet) devient une pièce de plus.
3. **Décor** sans les pièces : membrane lisse sur un fond uni, LaMa sur une texture.
4. **Carte** au format du moteur partagé (`scene.json`, calques, `full.jpg`, master), et les contrôles
   (raccord du décor, recomposition, poids).
5. **Effets du moteur**, marqués `auto` : la lumière du décor qui respire (`mist`), des braises
   au-dessus d'un feu, un halo sur une lueur, et des poussières qui dégagent le haut des personnages.
6. **Rig de départ** : YOLO propose les articulations des personnages. Pour une créature ou une pose
   mal reconnue, l'atelier place trois os le long de la silhouette. Vérifier les pivots sur l'image.

## Onglet Découpe

- **Masques** : chaque pièce a sa couleur. Pinceau (B) et gomme (E) retouchent la pièce choisie ;
  « Exclusif » retire aussi la matière peinte aux autres pièces.
- **SAM** (S) : un clic sur la pièce, Alt+clic hors de la pièce, puis « Découper » remplace la pièce
  choisie, « En nouvelle pièce » en crée une.
- **Cadrage** (F) : déplacer la fenêtre de la carte. La case Miroir retourne la carte.
- **Pièces** : nom, tag (personnage, tête, bras, aile, arme…), plan, ordre de superposition, suppression.
- **Plan** (parallaxe) : `décor`, la pièce bouge avec ce qui la porte ; `devant`, elle s'avance
  (11 × 4 px contre −24 × −6 px pour le décor). En automatique, seul un sujet coupé par le bas de la
  carte, sans coupe de panneau, passe devant : des pieds visibles ou un bord de panneau le
  feraient glisser sur le décor. Une image dont la moitié des pièces sont coupées par un panneau
  est un collage, et tout y reste dans le décor.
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

## Pré-requis

L'environnement Python des cartes (`~/.venvs/cards`) avec rembg, simple-lama-inpainting, pymatting,
OpenCV, SciPy, ultralytics, FastAPI et uvicorn. Les modèles se téléchargent au premier lancement.

Avec une carte NVIDIA, installer les versions CUDA de PyTorch et d'ONNX Runtime : une image passe
alors en moins d'une minute au lieu de six.

```powershell
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu130
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -m pip uninstall -y onnxruntime
& "$env:USERPROFILE\.venvs\cards\Scripts\python.exe" -m pip install onnxruntime-gpu
```

Une carte de 6 Go ne tient pas tous les modèles à la fois : chaque étape libère le sien
(`card_kit.release`), sinon la mémoire déborde et tout ralentit vingt fois.
