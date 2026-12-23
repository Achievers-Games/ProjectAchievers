<script lang="ts">
  import { boardApi, type BoardFeedback } from '#lib/board';
  import { FEEDBACK_STATUSES, feedbackStatusLabel } from '#lib/feedback';
  import Empty from '#lib/components/Empty.svelte';
  import type { FeedbackStatus } from '#prisma';
  import FeedbackQuote from './FeedbackQuote.svelte';

  let {
    feedback,
    act,
    onplan,
    onopen,
  }: {
    feedback: BoardFeedback[];
    act: (write: () => Promise<unknown>) => Promise<boolean>;
    onplan: (item: BoardFeedback) => void;
    onopen: (id: number) => void;
  } = $props();

  let status = $state<FeedbackStatus>('NEW');
  let declining = $state('');
  let reply = $state('');
  const items = $derived(feedback.filter((item) => item.status === status));

  const change = (item: BoardFeedback, next: FeedbackStatus, reason?: string) =>
    act(() => boardApi('PATCH', `/retours/${item.id}`, { status: next, reply: reason }));

  async function decline(event: SubmitEvent, item: BoardFeedback) {
    event.preventDefault();
    if (await change(item, 'DECLINED', reply)) {
      declining = '';
      reply = '';
    }
  }
</script>

<div class="mx-auto max-w-3xl space-y-3">
  <div class="flex flex-wrap gap-1.5" role="group" aria-label="Statut des retours">
    {#each FEEDBACK_STATUSES as key (key)}
      <button
        type="button"
        class="btn h-8 text-xs"
        aria-pressed={status === key}
        onclick={() => (status = key)}
      >
        {key === 'NEW' ? 'À trier' : feedbackStatusLabel(key)}
        ({feedback.filter((item) => item.status === key).length})
      </button>
    {/each}
  </div>
  {#each items as item (item.id)}
    <article class="card space-y-3 p-4">
      <FeedbackQuote {item} />
      <div class="flex flex-wrap items-center gap-2">
        {#if item.taskId}
          <button type="button" class="btn" onclick={() => onopen(item.taskId!)}>
            Voir la tâche #{item.taskId}
          </button>
        {:else}
          <button type="button" class="btn btn-primary" onclick={() => onplan(item)}>
            Ajouter au board
          </button>
        {/if}
        <select
          class="input w-auto"
          aria-label="Statut vu par le joueur"
          value={item.status}
          onchange={(event) => change(item, event.currentTarget.value as FeedbackStatus)}
        >
          {#each FEEDBACK_STATUSES as key (key)}
            <option value={key}>{feedbackStatusLabel(key)}</option>
          {/each}
        </select>
        {#if item.status !== 'DECLINED'}
          <button
            type="button"
            class="btn btn-ghost"
            aria-expanded={declining === item.id}
            onclick={() => {
              declining = declining === item.id ? '' : item.id;
              reply = '';
            }}>Refuser avec un motif</button
          >
        {/if}
      </div>
      {#if declining === item.id}
        <form class="space-y-2" onsubmit={(event) => decline(event, item)}>
          <textarea
            rows="3"
            required
            maxlength={1000}
            class="input h-auto py-2"
            aria-label="Motif du refus, envoyé au joueur"
            placeholder="Motif du refus, envoyé au joueur"
            bind:value={reply}></textarea>
          <button class="btn btn-danger">Refuser et prévenir le joueur</button>
        </form>
      {/if}
    </article>
  {:else}
    <Empty title={status === 'NEW' ? 'Aucun retour à trier' : 'Aucun retour ici'} />
  {/each}
</div>
