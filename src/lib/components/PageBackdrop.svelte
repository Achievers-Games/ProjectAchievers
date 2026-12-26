<script lang="ts">
  import { cssArt, firstArt, SHARP_WIDTH } from '#lib/art';

  /**
   * Une grande image derrière la page. Sur un profil elle reste vive ; ailleurs (`soft`), un
   * voile aux couleurs du thème l'atténue pour que la page se lise comme d'habitude.
   */
  let {
    images,
    motion = null,
    soft = false,
    fit = 'band',
  }: {
    images: string[];
    /** Un fond Steam animé : la vidéo joue par-dessus l'image fixe. */
    motion?: string | null;
    soft?: boolean;
    /**
     * `cover` : un fond fait pour tout l'écran (fond de profil Steam). `band` : une image de jeu,
     * en bandeau en haut de la page à sa vraie taille, qui se fond dans le fond de la page.
     */
    fit?: 'cover' | 'band';
  } = $props();

  /**
   * L'image retenue : la première qui existe. Sans grande image, l'en-tête du jeu étiré serait
   * pixelisé : on le floute en ambiance.
   */
  let found = $state<{ url: string; width: number } | null>(null);
  const shown = $derived(found && images.includes(found.url) ? found : null);

  // Une image de secours n'est pas faite pour tout l'écran, même à la place d'un fond qui l'était.
  const blurred = $derived(
    shown !== null && shown.width < SHARP_WIDTH && (fit === 'band' || shown.url !== images[0]),
  );

  $effect(() => firstArt(images, (art) => (found = art)));
</script>

<div
  class="page-backdrop"
  data-soft={soft ? '' : undefined}
  data-fit={blurred ? 'blur' : fit}
  style:--art={cssArt(shown ? [shown.url] : images)}
  aria-hidden="true"
>
  {#if motion}
    <!-- Coupée si l'on préfère moins d'animations ; l'image fixe reste. -->
    <video
      class="page-backdrop-video"
      src={motion}
      poster={images[0]}
      autoplay
      muted
      loop
      playsinline
    ></video>
  {/if}
</div>
