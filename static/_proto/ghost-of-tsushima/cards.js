// Carte décrite par scene.json (moteur commun de l'atelier), faite par tools/cards-v3/flow_rig.py.
(() => {
  const folder = new URL('.', document.currentScript.src);
  let scene;
  (window.AchieversCards ??= {})['ghost-of-tsushima'] = {
    async mount(canvas, level = 3) {
      const render = await (scene ??= import(new URL('../shared/card-engine.js', folder)).then(
        ({ loadCardScene }) => loadCardScene(folder),
      ));
      return render(canvas, level);
    },
  };
})();
