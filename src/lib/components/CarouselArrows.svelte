<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';

  let {
    controls,
    previous,
    next,
    previousDisabled = false,
    nextDisabled = false,
    previousLabel = m.rail_previous(),
    nextLabel = m.rail_next(),
  }: {
    controls: string;
    previous: () => void;
    next: () => void;
    previousDisabled?: boolean;
    nextDisabled?: boolean;
    previousLabel?: string;
    nextLabel?: string;
  } = $props();
</script>

<button
  type="button"
  class="carousel-arrow left-2"
  aria-label={previousLabel}
  aria-controls={controls}
  disabled={previousDisabled}
  onclick={previous}
>
  <ChevronLeft size={18} aria-hidden="true" />
</button>
<button
  type="button"
  class="carousel-arrow right-2"
  aria-label={nextLabel}
  aria-controls={controls}
  disabled={nextDisabled}
  onclick={next}
>
  <ChevronRight size={18} aria-hidden="true" />
</button>
