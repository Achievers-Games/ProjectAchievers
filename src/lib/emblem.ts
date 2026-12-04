const EMBLEM_SIZE = 256;

/** Le navigateur recadre et réduit l'image : le serveur ne reçoit qu'un petit carré. */
export async function shrinkEmblem(file: File) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = EMBLEM_SIZE;
  canvas.height = EMBLEM_SIZE;
  canvas
    .getContext('2d')
    ?.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      EMBLEM_SIZE,
      EMBLEM_SIZE,
    );
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.85));
  return blob ? new File([blob], 'emblem', { type: blob.type }) : file;
}

/** Remplace le fichier choisi par sa version réduite, puis envoie le formulaire. */
export async function pickEmblem(event: Event & { currentTarget: HTMLInputElement }) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  const small = await shrinkEmblem(file).catch(() => file);
  const transfer = new DataTransfer();
  transfer.items.add(small);
  input.files = transfer.files;
  input.form?.requestSubmit();
}
