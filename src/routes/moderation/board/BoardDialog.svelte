<script lang="ts">
  import { onMount, type Snippet } from 'svelte';

  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } =
    $props();
  let dialog = $state<HTMLDialogElement>();
  onMount(() => dialog?.showModal());
</script>

<dialog
  bind:this={dialog}
  aria-label={title}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
  class="m-auto max-h-[90dvh] w-[min(40rem,calc(100vw-1.5rem))] overflow-auto rounded-xl border border-line bg-surface p-5 text-ink shadow-2xl backdrop:bg-black/65"
>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-lg font-semibold">{title}</h2>
      <button type="button" class="btn btn-ghost" onclick={onclose}>Fermer</button>
    </div>
    {@render children()}
  </div>
</dialog>
