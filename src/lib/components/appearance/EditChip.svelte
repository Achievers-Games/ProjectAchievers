<script lang="ts">
  import Pencil from '@lucide/svelte/icons/pencil';

  /**
   * L'étiquette d'un élément modifiable en mode personnalisation : toujours visible, elle dit ce
   * qui se change sans avoir à survoler la page. Elle se place dans l'élément, qui reçoit le clic.
   */
  let {
    label,
    place = 'corner',
  }: {
    label: string;
    /** En haut à gauche d'un grand bloc, sous un élément rond, ou à droite d'un élément en ligne. */
    place?: 'corner' | 'below' | 'end';
  } = $props();
</script>

<span class="edit-chip" data-place={place} aria-hidden="true">
  <Pencil size={11} />{label}
</span>
