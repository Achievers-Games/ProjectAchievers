<script lang="ts">
  /**
   * Retire la couleur du haut de l'image : il n'en reste, depuis le bas, que la part de succès
   * débloquée. À poser sur l'image, dans un cadre en `isolation: isolate`.
   */
  let { percent }: { percent: number | null } = $props();
</script>

{#if percent !== null && percent < 100}
  <span class="grey" style:height="{100 - Math.max(0, percent)}%"></span>
{/if}

<style>
  .grey {
    position: absolute;
    inset: 0 0 auto;
    display: block;
    background: #808080;
    mix-blend-mode: saturation;
    pointer-events: none;
  }
</style>
