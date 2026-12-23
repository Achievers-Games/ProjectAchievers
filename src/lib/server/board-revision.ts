let revision = Date.now();

/** Change à chaque écriture : une page ouverte ne relit le board que s'il a bougé. */
export const boardRevision = () => revision;
export const boardChanged = () => {
  revision++;
};
