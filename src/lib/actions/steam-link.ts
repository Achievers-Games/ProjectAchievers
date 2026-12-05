/** La page boutique d'un jeu Steam, sur le web et dans l'application. */
export function steamStore(appId: string) {
  return {
    web: `https://store.steampowered.com/app/${appId}/`,
    app: `steam://store/${appId}`,
  };
}

/** Le temps laissé à l'application Steam pour prendre la main avant de basculer sur le web. */
const FALLBACK_DELAY = 1500;

/**
 * Un lien vers la page Steam d'un jeu, qui ouvre l'application si elle est installée.
 *
 * Aucun navigateur ne dit si un protocole comme `steam://` est pris en charge. Le lien porte donc
 * l'adresse web : clic du milieu, Ctrl+clic, « copier le lien » et les lecteurs d'écran la voient
 * telle quelle. Seul un clic gauche simple, sur un appareil à souris, tente l'application ; si la
 * page garde le focus après un court délai, c'est que rien ne s'est ouvert, et la page web prend
 * le relais dans un nouvel onglet. Sur mobile, le web directement : le client Steam n'y est pas.
 */
export function steamLink(element: HTMLAnchorElement, appId: string) {
  let id = appId;
  let timer = 0;

  function cancel() {
    clearTimeout(timer);
    removeEventListener('blur', cancel);
    document.removeEventListener('visibilitychange', cancel);
  }

  function onClick(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    event.preventDefault();
    cancel();
    const { web, app } = steamStore(id);
    // L'application qui s'ouvre prend le focus : la page le perd, ou passe en arrière-plan.
    addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    timer = window.setTimeout(() => {
      cancel();
      if (!document.hasFocus() || document.hidden) return;
      const tab = window.open(web, '_blank');
      if (tab) tab.opener = null;
      else location.assign(web);
    }, FALLBACK_DELAY);
    location.href = app;
  }

  element.addEventListener('click', onClick);
  return {
    update(next: string) {
      id = next;
    },
    destroy() {
      cancel();
      element.removeEventListener('click', onClick);
    },
  };
}
