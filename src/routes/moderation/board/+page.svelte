<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    BOARD_PRIORITIES,
    BOARD_STATUSES,
    BOARD_STATUS_LABELS,
    BOARD_TYPE_LABELS,
    boardApi,
    type Board,
    type BoardFeedback,
  } from '#lib/board';
  import type { BoardStatus } from '#prisma';
  import BoardAccess from './BoardAccess.svelte';
  import FeedbackInbox from './FeedbackInbox.svelte';
  import TaskDialog from './TaskDialog.svelte';

  /** Entre deux relectures, tant que l'onglet est visible ; le site répond « inchangé » sans lire la base. */
  const REFRESH_EVERY = 5000;
  const DONE_SHOWN = 10;

  let { data } = $props();
  let board = $state.raw<Board>(untrack(() => data.board));
  let who = $state('');
  let allDone = $state(false);
  let over = $state<BoardStatus | null>(null);
  let problem = $state('');
  let access = $state(false);
  /** La fiche ouverte : une tâche, ou une nouvelle, parfois tirée d'un retour. */
  let opened = $state.raw<{ id?: number; feedback?: BoardFeedback } | null>(null);

  const newCount = $derived(board.feedback.filter((item) => item.status === 'NEW').length);
  const connected = $derived(board.tokens.some((token) => token.lastUsedAt));
  const shown = $derived(
    board.tasks.filter((task) =>
      who === '' ? true : who === '-' ? !task.assignee : task.assignee?.handle === who,
    ),
  );
  const columns = $derived(
    BOARD_STATUSES.map((status) => {
      const tasks = shown.filter((task) => task.status === status);
      if (status !== 'DONE') {
        tasks.sort(
          (a, b) =>
            BOARD_PRIORITIES.indexOf(a.priority) - BOARD_PRIORITIES.indexOf(b.priority) ||
            a.id - b.id,
        );
      }
      return {
        status,
        count: tasks.length,
        tasks: status === 'DONE' && !allDone ? tasks.slice(0, DONE_SHOWN) : tasks,
      };
    }),
  );

  async function refresh() {
    try {
      const next = await boardApi<Board | { unchanged: true }>('GET', `?rev=${board.revision}`);
      if (!('unchanged' in next)) board = next;
      problem = '';
    } catch (cause) {
      problem = (cause as Error).message;
    }
  }

  /** Une écriture, puis la relecture qui la montre. Vrai si elle est passée. */
  async function act(write: () => Promise<unknown>) {
    let failure = '';
    try {
      await write();
    } catch (cause) {
      failure = (cause as Error).message;
    }
    await refresh();
    if (failure) problem = failure;
    return !failure;
  }

  onMount(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const turn = async () => {
      clearTimeout(timer);
      if (document.visibilityState !== 'visible') return;
      await refresh();
      clearTimeout(timer);
      if (alive) timer = setTimeout(turn, REFRESH_EVERY);
    };
    timer = setTimeout(turn, REFRESH_EVERY);
    document.addEventListener('visibilitychange', turn);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', turn);
    };
  });

  function drop(event: DragEvent, status: BoardStatus) {
    event.preventDefault();
    over = null;
    const id = Number(event.dataTransfer?.getData('text/x-board-task'));
    const task = board.tasks.find((item) => item.id === id);
    if (task && task.status !== status) void act(() => boardApi('PATCH', `/${id}`, { status }));
  }
</script>

<svelte:head>
  <title>Board — Project Achievers</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="space-y-4">
  <a href="/moderation" class="text-sm text-muted">← Modération</a>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h1>Board</h1>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn" onclick={() => (access = true)}>
        {#if connected}<span class="text-success" aria-hidden="true">●</span> Claude connecté
        {:else}Connecter mon Claude{/if}
      </button>
      <button type="button" class="btn btn-primary" onclick={() => (opened = {})}>
        Nouvelle tâche
      </button>
    </div>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <nav class="flex gap-1" aria-label="Vues du board">
      <a
        href="?vue=taches"
        class="btn {data.view === 'tasks' ? 'btn-primary' : ''}"
        aria-current={data.view === 'tasks' ? 'page' : undefined}
        data-sveltekit-reset="false">Tâches</a
      >
      <a
        href="?vue=retours"
        class="btn {data.view === 'feedback' ? 'btn-primary' : ''}"
        aria-current={data.view === 'feedback' ? 'page' : undefined}
        data-sveltekit-reset="false">Retours{newCount ? ` (${newCount})` : ''}</a
      >
    </nav>
    {#if data.view === 'tasks' && board.team.length > 1}
      <select class="input w-auto" aria-label="Filtrer par personne" bind:value={who}>
        <option value="">Toutes les tâches</option>
        {#each board.team as person (person.handle)}
          <option value={person.handle}>{person.displayName}</option>
        {/each}
        <option value="-">À prendre</option>
      </select>
    {/if}
  </div>

  {#if problem}<p class="text-sm text-danger" role="alert">{problem}</p>{/if}

  {#if data.view === 'tasks'}
    <div class="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {#each columns as column (column.status)}
        <section
          class="column"
          class:over={over === column.status}
          data-status={column.status}
          aria-label={BOARD_STATUS_LABELS[column.status]}
          ondragover={(event) => {
            if (!event.dataTransfer?.types.includes('text/x-board-task')) return;
            event.preventDefault();
            over = column.status;
          }}
          ondragleave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) over = null;
          }}
          ondrop={(event) => drop(event, column.status)}
        >
          <h2 class="flex items-center justify-between text-sm">
            {BOARD_STATUS_LABELS[column.status]}
            <span class="font-normal text-muted">{column.count}</span>
          </h2>
          {#each column.tasks as task (task.id)}
            <button
              type="button"
              class="task"
              class:high={task.priority === 'HIGH'}
              draggable="true"
              ondragstart={(event) => {
                event.dataTransfer?.setData('text/x-board-task', String(task.id));
              }}
              onclick={() => (opened = { id: task.id })}
            >
              <span class="flex flex-wrap gap-x-2 text-xs text-muted">
                <span>#{task.id}</span>
                <span>{BOARD_TYPE_LABELS[task.type]}</span>
                {#if task.priority === 'HIGH'}
                  <span class="font-semibold text-gold">Prioritaire</span>
                {/if}
              </span>
              <span class="break-words text-sm font-medium">{task.title}</span>
              <span class="flex flex-wrap gap-x-2 text-xs text-muted">
                <span>{task.assignee?.displayName ?? 'À prendre'}</span>
                {#if task.notes}<span>{task.notes} note{task.notes > 1 ? 's' : ''}</span>{/if}
                {#if task.link}<span>Lien</span>{/if}
              </span>
            </button>
          {:else}
            <p class="py-3 text-center text-xs text-muted">Rien ici</p>
          {/each}
          {#if column.tasks.length < column.count}
            <button
              type="button"
              class="text-xs text-muted underline"
              onclick={() => (allDone = true)}
            >
              Voir les {column.count} tâches
            </button>
          {/if}
        </section>
      {/each}
    </div>
  {:else}
    <FeedbackInbox
      feedback={board.feedback}
      {act}
      onplan={(feedback) => (opened = { feedback })}
      onopen={(id) => (opened = { id })}
    />
  {/if}
</div>

{#if opened}
  {#key opened}
    <TaskDialog {...opened} {board} {refresh} onclose={() => (opened = null)} />
  {/key}
{/if}
{#if access}
  <BoardAccess tokens={board.tokens} {refresh} onclose={() => (access = false)} />
{/if}

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border: 1px solid rgb(var(--line));
    border-top: 3px solid var(--column);
    border-radius: 0.75rem;
    background: rgb(var(--surface));
    padding: 0.75rem;
  }
  .column[data-status='BACKLOG'] {
    --column: rgb(var(--silver));
  }
  .column[data-status='DOING'] {
    --column: rgb(var(--accent));
  }
  .column[data-status='REVIEW'] {
    --column: rgb(var(--gold));
  }
  .column[data-status='DONE'] {
    --column: rgb(var(--success));
  }
  .column.over {
    outline: 2px dashed var(--column);
  }
  .task {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    width: 100%;
    border: 1px solid rgb(var(--line));
    border-radius: 0.5rem;
    background: rgb(var(--raised));
    padding: 0.6rem 0.7rem;
    text-align: left;
    cursor: pointer;
  }
  .task:hover {
    border-color: rgb(var(--accent));
  }
  .task.high {
    border-left: 3px solid rgb(var(--gold));
  }
</style>
