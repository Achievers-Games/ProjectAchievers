<script lang="ts">
  import { untrack } from 'svelte';
  import {
    BOARD_PRIORITIES,
    BOARD_PRIORITY_LABELS,
    BOARD_STATUSES,
    BOARD_STATUS_LABELS,
    BOARD_TYPES,
    BOARD_TYPE_LABELS,
    boardApi,
    type Board,
    type BoardFeedback,
    type BoardTaskDetail,
  } from '#lib/board';
  import { formatRelative } from '#lib/labels';
  import type { BoardStatus } from '#prisma';
  import BoardDialog from './BoardDialog.svelte';
  import FeedbackQuote from './FeedbackQuote.svelte';

  let {
    id: openedId,
    feedback,
    board,
    refresh,
    onclose,
  }: {
    id?: number;
    feedback?: BoardFeedback;
    board: Board;
    refresh: () => Promise<void>;
    onclose: () => void;
  } = $props();

  const fieldsOf = (task: BoardTaskDetail) => ({
    title: task.title,
    details: task.details,
    type: task.type,
    priority: task.priority,
    status: task.status,
    assignee: task.assignee?.handle ?? '',
    link: task.link ?? '',
  });
  type Fields = ReturnType<typeof fieldsOf>;
  const FIELDS = ['title', 'details', 'type', 'priority', 'status', 'assignee', 'link'] as const;

  let id = $state(untrack(() => openedId));
  let detail = $state.raw<BoardTaskDetail | null>(null);
  let saved = $state.raw<Fields>({
    title: '',
    details: '',
    type: untrack(() => (feedback?.kind === 'BUG' ? 'BUG' : 'FEATURE')),
    priority: 'NORMAL',
    status: 'BACKLOG',
    assignee: '',
    link: '',
  });
  let form = $state<Fields>(untrack(() => ({ ...saved })));
  let note = $state('');
  let problem = $state('');
  let busy = $state(false);

  const quotes = $derived(detail?.feedback ?? (feedback ? [feedback] : []));
  // Seuls les champs changés partent : ils n'écrasent pas ce que quelqu'un d'autre vient d'écrire.
  const changes = $derived(
    Object.fromEntries(
      FIELDS.filter((key) => form[key] !== saved[key]).map((key) => [key, form[key]]),
    ),
  );
  const dirty = $derived(Object.keys(changes).length > 0);

  /** Reprend la tâche du serveur, sauf les champs en cours de modification ici. */
  function receive(task: BoardTaskDetail) {
    const next = fieldsOf(task);
    const merged = { ...next };
    for (const key of FIELDS) {
      if (form[key] !== saved[key]) Object.assign(merged, { [key]: form[key] });
    }
    form = merged;
    saved = next;
    detail = task;
  }

  // La fiche suit les écritures de l'équipe et de Claude pendant qu'elle est ouverte.
  const updatedAt = $derived(board.tasks.find((task) => task.id === id)?.updatedAt);
  $effect(() => {
    void updatedAt;
    if (!id) return;
    let stale = false;
    boardApi<BoardTaskDetail>('GET', `/${id}`).then(
      (task) => {
        if (!stale) untrack(() => receive(task));
      },
      (cause: Error) => {
        if (!stale) problem = cause.message;
      },
    );
    return () => {
      stale = true;
    };
  });

  async function act(write: () => Promise<void>) {
    busy = true;
    problem = '';
    try {
      await write();
      await refresh();
    } catch (cause) {
      problem = (cause as Error).message;
    }
    busy = false;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    void act(async () => {
      const task = id
        ? await boardApi<BoardTaskDetail>('PATCH', `/${id}`, changes)
        : await boardApi<BoardTaskDetail>('POST', '', { ...form, feedbackId: feedback?.id });
      saved = { ...form };
      receive(task);
      id = task.id;
    });
  }

  function addNote(event: SubmitEvent) {
    event.preventDefault();
    void act(async () => {
      receive(await boardApi<BoardTaskDetail>('POST', `/${id}/notes`, { text: note }));
      note = '';
    });
  }

  function remove() {
    if (!confirm(`Supprimer la tâche #${id} ? C'est définitif.`)) return;
    void act(async () => {
      await boardApi('DELETE', `/${id}`);
      onclose();
    });
  }

  function close() {
    if ((!dirty && !note.trim()) || confirm('Fermer sans enregistrer ?')) onclose();
  }
</script>

<BoardDialog title={id ? `Tâche #${id}` : 'Nouvelle tâche'} onclose={close}>
  {#each quotes as item (item.id)}
    <blockquote class="rounded-lg bg-raised p-3"><FeedbackQuote {item} /></blockquote>
  {/each}
  {#if id && !detail}
    {#if !problem}<p class="text-sm text-muted">Chargement…</p>{/if}
  {:else}
    <form class="space-y-3" onsubmit={save}>
      <label class="field">
        Titre
        <input
          class="input"
          required
          maxlength={140}
          placeholder="Ce qu'il faut faire, en une phrase"
          bind:value={form.title}
        />
      </label>
      <label class="field">
        Détails
        <textarea class="input h-auto py-2" rows="5" maxlength={8000} bind:value={form.details}
        ></textarea>
      </label>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label class="field">
          État
          <select class="input" bind:value={form.status}>
            {#each BOARD_STATUSES as key (key)}
              <option value={key}>{BOARD_STATUS_LABELS[key]}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          Personne
          <select class="input" bind:value={form.assignee}>
            <option value="">À prendre</option>
            {#each board.team as person (person.handle)}
              <option value={person.handle}>{person.displayName}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          Type
          <select class="input" bind:value={form.type}>
            {#each BOARD_TYPES as key (key)}
              <option value={key}>{BOARD_TYPE_LABELS[key]}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          Priorité
          <select class="input" bind:value={form.priority}>
            {#each BOARD_PRIORITIES as key (key)}
              <option value={key}>{BOARD_PRIORITY_LABELS[key]}</option>
            {/each}
          </select>
        </label>
      </div>
      <label class="field">
        Lien
        <input
          class="input"
          type="url"
          pattern="https://.*"
          maxlength={500}
          placeholder="https://"
          bind:value={form.link}
        />
      </label>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-primary" disabled={busy || !form.title.trim() || (!!id && !dirty)}>
          {id ? 'Enregistrer' : 'Créer la tâche'}
        </button>
        {#if saved.link}
          <a class="btn" href={saved.link} target="_blank" rel="noreferrer">Ouvrir le lien</a>
        {/if}
        {#if id}
          <button type="button" class="btn btn-danger ml-auto" disabled={busy} onclick={remove}>
            Supprimer
          </button>
        {/if}
      </div>
    </form>
  {/if}
  {#if problem}<p class="text-sm text-danger" role="alert">{problem}</p>{/if}
  {#if detail}
    <section class="space-y-2">
      <h3 class="text-sm font-semibold">Journal</h3>
      <ul class="space-y-2 text-sm">
        {#each detail.entries as entry (entry.id)}
          <li>
            <span class="text-xs text-muted">
              {entry.claude ? `Claude de ${entry.author}` : entry.author} ·
              {formatRelative(entry.createdAt)}
            </span>
            <p class="whitespace-pre-wrap break-words">
              {#if entry.kind === 'NOTE'}{entry.text}
              {:else if entry.kind === 'STATUS'}
                Passée en « {BOARD_STATUS_LABELS[entry.text as BoardStatus]} »
              {:else if entry.text}Confiée à {entry.text}
              {:else}Remise à prendre{/if}
            </p>
          </li>
        {/each}
      </ul>
      <form class="space-y-2" onsubmit={addNote}>
        <label class="field">
          Ajouter une note
          <textarea class="input h-auto py-2" rows="2" maxlength={4000} bind:value={note}
          ></textarea>
        </label>
        <button class="btn" disabled={busy || !note.trim()}>Ajouter</button>
      </form>
    </section>
  {/if}
</BoardDialog>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8rem;
    color: rgb(var(--muted));
  }
  .field .input {
    color: rgb(var(--ink));
  }
</style>
