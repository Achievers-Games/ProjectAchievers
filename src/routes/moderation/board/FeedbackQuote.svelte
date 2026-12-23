<script lang="ts">
  import type { BoardFeedback } from '#lib/board';
  import { feedbackAreaLabel, feedbackKindLabel } from '#lib/feedback';
  import { formatRelative } from '#lib/labels';

  let { item }: { item: BoardFeedback } = $props();
</script>

<div class="space-y-2">
  <p class="text-xs text-muted">
    {feedbackKindLabel(item.kind)} · {feedbackAreaLabel(item.area)} ·
    <a href="/u/{item.user.handle}" class="underline">{item.user.displayName}</a>
    · {formatRelative(item.createdAt)}
  </p>
  <p class="whitespace-pre-wrap break-words text-sm">{item.content}</p>
  {#if item.userAgent}<p class="break-all text-xs text-muted">{item.userAgent}</p>{/if}
  {#if item.reply}
    <p class="whitespace-pre-wrap break-words border-l-2 border-line pl-3 text-sm text-muted">
      {item.reply}
    </p>
  {/if}
</div>
