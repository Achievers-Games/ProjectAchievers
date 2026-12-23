<script lang="ts">
  import { boardApi, type BoardToken } from '#lib/board';
  import { formatRelative } from '#lib/labels';
  import BoardDialog from './BoardDialog.svelte';

  let {
    tokens,
    refresh,
    onclose,
  }: { tokens: BoardToken[]; refresh: () => Promise<void>; onclose: () => void } = $props();

  let name = $state('');
  /** Le code qui vient d'être créé : il ne sera plus jamais montré. */
  let fresh = $state.raw<{ id: string; token: string } | null>(null);
  let copied = $state(false);
  let problem = $state('');
  const freshUsed = $derived(tokens.some((item) => item.id === fresh?.id && item.lastUsedAt));

  async function act(write: () => Promise<void>) {
    problem = '';
    try {
      await write();
      await refresh();
    } catch (cause) {
      problem = (cause as Error).message;
    }
  }

  function create(event: SubmitEvent) {
    event.preventDefault();
    void act(async () => {
      fresh = await boardApi('POST', '/acces', { name });
      copied = false;
      name = '';
    });
  }

  function remove(item: BoardToken) {
    if (!confirm(`Retirer l'accès « ${item.name} » ? Ce Claude ne pourra plus ouvrir le board.`))
      return;
    void act(async () => {
      await boardApi('DELETE', `/acces/${item.id}`);
      if (fresh?.id === item.id) fresh = null;
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(fresh!.token);
      copied = true;
    } catch {
      problem = 'Le navigateur a refusé la copie.';
    }
  }
</script>

<BoardDialog title="Claude sur mon ordinateur" {onclose}>
  {#if freshUsed}
    <p class="text-sm" role="status">Claude est connecté au board sur cet ordinateur.</p>
  {:else if fresh}
    <ol class="list-decimal space-y-3 pl-5 text-sm">
      <li>
        Copie ce code. Il ne sera plus affiché, et il ne faut pas le coller dans une conversation.
        <div class="mt-1 flex items-center gap-2">
          <code>{fresh.token.slice(0, 8)}…</code>
          <button type="button" class="btn btn-primary" onclick={copy}>
            {copied ? 'Copié' : 'Copier le code'}
          </button>
        </div>
      </li>
      <li>
        Dans un terminal ouvert dans le dossier du site, lance
        <code class="rounded bg-raised px-1.5 py-0.5">node scripts/board.mjs connexion</code>
      </li>
      <li>Colle le code quand il est demandé. Cette fenêtre change toute seule ensuite.</li>
    </ol>
  {:else}
    <p class="text-sm text-muted">
      Un accès par ordinateur. Il permet à ton Claude de lire le board, d'ajouter des tâches, de les
      faire avancer et de relier les retours. Il ne peut ni supprimer, ni répondre à un joueur.
    </p>
    <form class="flex flex-wrap gap-2" onsubmit={create}>
      <input
        class="input max-w-xs"
        required
        maxlength={60}
        aria-label="Nom de l'ordinateur"
        placeholder="Exemple : PC fixe"
        bind:value={name}
      />
      <button class="btn btn-primary" disabled={!name.trim()}>Créer un accès</button>
    </form>
  {/if}
  {#if problem}<p class="text-sm text-danger" role="alert">{problem}</p>{/if}
  {#if tokens.length}
    <ul class="divide-y divide-line rounded-lg border border-line">
      {#each tokens as item (item.id)}
        <li class="flex items-center gap-3 px-3 py-2 text-sm">
          <span class="font-medium">{item.name}</span>
          <span class="text-xs text-muted">
            {item.lastUsedAt ? `Utilisé ${formatRelative(item.lastUsedAt)}` : 'Jamais utilisé'}
          </span>
          <button type="button" class="btn btn-ghost ml-auto" onclick={() => remove(item)}>
            Retirer
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</BoardDialog>
