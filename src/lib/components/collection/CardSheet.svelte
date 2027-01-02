<script lang="ts">
  import { onMount, type ComponentProps } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import Left from '@lucide/svelte/icons/chevron-left';
  import Right from '@lucide/svelte/icons/chevron-right';
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Layers from '@lucide/svelte/icons/layers';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import { enhance } from '$app/forms';
  import { editionStill } from '#lib/animated-card';
  import { editionName } from '#lib/booster-reveal/reveal';
  import { bestOwned, KIND_COLORS, ownedEdition, type CollectionSlot } from '#lib/card-collection';
  import CardBannerChoice from '#lib/components/CardBannerChoice.svelte';
  import GameBoxOpen, { type ShelfGame } from '#lib/components/GameBoxOpen.svelte';
  import GameBoxSide from '#lib/components/GameBoxSide.svelte';
  import { submitInPlace } from '#lib/forms';
  import { formatPercent, formatShare, universeLabel } from '#lib/labels';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import type { EditionKind } from '#prisma';
  import CollectionCard from './CollectionCard.svelte';
  import MissingCard from './MissingCard.svelte';

  /** La fiche d'une carte, la même depuis la collection et à la fin d'un booster. */
  let {
    slot,
    kind: shown = null,
    status = null,
    count = null,
    person,
    bannerEditionId,
    coverId = slot.coverId,
    universe = null,
    onclose,
    onmove,
    oncover,
  }: {
    slot: CollectionSlot;
    /** L'édition à montrer d'abord ; sinon la plus rare possédée. */
    kind?: EditionKind | null;
    /** À la fin d'un booster : nouvelle carte ou doublon. */
    status?: string | null;
    count?: string | null;
    person: ComponentProps<typeof CardBannerChoice>['person'];
    bannerEditionId: string | null;
    coverId?: string | null;
    /** L'état de l'univers, avec un lien vers son étage de la collection. */
    universe?: { have: number; all: number } | null;
    onclose: () => void;
    onmove: (direction: -1 | 1) => void;
    /** L'image de la boîte a changé. */
    oncover?: (editionId: string) => void;
  } = $props();

  let dialog: HTMLDialogElement;
  let picked = $state<EditionKind | null>(null);
  $effect.pre(() => {
    void slot;
    void shown;
    picked = null;
  });
  const kind = $derived(picked ?? shown ?? bestOwned(slot));
  const edition = $derived(ownedEdition(slot, kind));
  const onBox = $derived(edition !== null && coverId === edition.editionId);

  let boxOpen = $state(false);
  let mini = $state<HTMLElement>();
  let canvas: HTMLCanvasElement | null = null;
  const boxGame = $derived<ShelfGame>({
    id: slot.id,
    slug: slot.slug,
    name: slot.name,
    platform: slot.platform,
    console: slot.console,
    headerUrl: null,
    totalAchievements: slot.totalAchievements,
    progress: slot.progress,
    cover: edition && { ...edition, artwork: slot.artwork },
  });

  onMount(() => {
    const before = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  });

  const date = (at: Date | string) =>
    new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' }).format(new Date(at));
  function keys(event: KeyboardEvent) {
    event.stopPropagation();
    // L'aperçu de la bannière a son propre dialogue, posé par-dessus.
    if ((event.target as Element).closest('dialog') !== dialog) return;
    if (event.key === 'ArrowLeft') onmove(-1);
    if (event.key === 'ArrowRight') onmove(1);
  }

  /** Une Mythique joue son intro à l'ouverture, puis sa boucle. */
  const playIntro = () =>
    canvas?.dispatchEvent(new CustomEvent('achievers:card-replay', { detail: { intro: true } }));
  function ready(node: HTMLCanvasElement) {
    canvas = node;
    // Deux images plus tard : la carte a dessiné sa première image, sans quoi l'intro ne part pas.
    if (kind === 'MYTHIQUE') requestAnimationFrame(() => requestAnimationFrame(playIntro));
  }
</script>

<dialog
  bind:this={dialog}
  class="card-sheet"
  aria-label={slot.name}
  oncancel={(event) => {
    event.preventDefault();
    event.stopPropagation();
    onclose();
  }}
  onkeydown={keys}
>
  <div class="in">
    <button type="button" class="x" onclick={onclose} aria-label={m.reveal_close()}
      ><X size={20} /></button
    >
    <div class="stage">
      <button type="button" class="nav" onclick={() => onmove(-1)} aria-label={m.booster_previous()}
        ><Left size={26} /></button
      >
      <div class="hold">
        {#key `${slot.id}${kind}`}
          {#if edition}<CollectionCard {slot} {edition} big onready={ready} />{:else}<MissingCard
              {slot}
            />{/if}
        {/key}
      </div>
      <button type="button" class="nav next" onclick={() => onmove(1)} aria-label={m.booster_next()}
        ><Right size={26} /></button
      >
      {#if count}<span class="count tabular">{count}</span>{/if}
      {#if kind === 'MYTHIQUE'}<button type="button" class="replay" onclick={playIntro}
          >{m.booster_replay()}</button
        >{/if}
    </div>
    <div class="side">
      <header aria-live="polite">
        <h2>{slot.name}</h2>
        {#if edition}
          <p>
            {#if status}<b>{status}</b>{:else}{m.collection_obtained({
                date: date(edition.obtainedAt),
              })}{/if}
            {#if edition.ownerShare !== null}<br />{m.collection_owned_by({
                share: formatShare(edition.ownerShare),
              })}{/if}
          </p>
        {:else}<p>{m.collection_missing_help()}</p>{/if}
      </header>
      <div class="eds" role="group" aria-label={m.collection_editions()}>
        {#each slot.kinds as option (option)}
          {@const won = ownedEdition(slot, option) !== null}
          <button
            type="button"
            style:--c={KIND_COLORS[option]}
            disabled={!won}
            aria-pressed={kind === option}
            onclick={() => (picked = option)}
          >
            <b>{editionName[option]()}</b><small
              >{won ? m.collection_won() : m.collection_show_missing()}</small
            >
          </button>
        {/each}
      </div>
      {#if edition && slot.progress}
        <div class="use">
          <button
            type="button"
            class="mini"
            bind:this={mini}
            style:visibility={boxOpen ? 'hidden' : null}
            onclick={() => (boxOpen = true)}
          >
            <span class="box" aria-hidden="true">
              <GameBoxSide game={boxGame} side="spine" />
              <span class="face"><GameBoxSide game={boxGame} side="cover" detailed /></span>
            </span>
            <small>{m.box_take_out()}</small>
          </button>
          <div>
            <form
              method="POST"
              action="/boosters/collection?/image"
              use:enhance={submitInPlace(() => oncover?.(edition.editionId))}
            >
              <button
                class="btn"
                class:btn-primary={!onBox}
                disabled={onBox}
                name="editionId"
                value={edition.editionId}
              >
                {onBox ? m.box_image_set() : m.box_set_image()}
              </button>
            </form>
            {#key edition.editionId}
              <CardBannerChoice
                card={{
                  ...edition,
                  game: { headerUrl: editionStill(edition.assetPath, null) },
                  bannerCompletion: slot.bannerCompletion,
                }}
                {person}
                equipped={bannerEditionId === edition.editionId}
              />
            {/key}
          </div>
        </div>
      {:else if !edition}<a class="btn btn-primary wide" href="/boosters">{m.collection_open()}</a
        >{/if}
      <div class="links">
        {#if slot.progress}
          <div class="prog">
            <span
              >{slot.progress.completion === 100
                ? m.shards_from_completion()
                : m.collection_game_progress({
                    progress: formatPercent(Math.floor(slot.progress.completion)),
                  })}</span
            >
            <i><i style:width="{slot.progress.completion}%"></i></i>
          </div>
        {:else}<p class="prog">{m.collection_game_absent()}</p>{/if}
        <a href="/jeux/{slot.slug}"><Gamepad2 size={17} />{m.collection_banner_game_page()}</a>
        {#if slot.guideHref}<a href={slot.guideHref}><BookOpen size={17} />{m.collection_guide()}</a
          >{/if}
        {#if !slot.progress && slot.steamHref}<a
            href={slot.steamHref}
            target="_blank"
            rel="noreferrer"><ExternalLink size={17} />{m.collection_steam_page()}</a
          >{/if}
        {#if universe}<a href="/boosters/collection#univers-{slot.theme}"
            ><Layers size={17} />{m.collection_universe({ name: universeLabel(slot.theme) })}<span
              class="tabular">{universe.have} / {universe.all}</span
            ></a
          >{/if}
      </div>
    </div>
  </div>
</dialog>
{#if boxOpen}
  <GameBoxOpen
    games={[boxGame]}
    start={0}
    hrefOf={() => `/jeux/${slot.slug}`}
    elementOf={() => mini?.querySelector<HTMLElement>('.box') ?? null}
    onclose={() => (boxOpen = false)}
    onmove={() => {}}
    onpick={() => {}}
  />
{/if}

<style>
  dialog {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    overflow: hidden auto;
    border: 0;
    background: rgb(7 6 14);
    color: rgb(var(--ink));
    text-align: left;
  }
  .in {
    display: grid;
    min-height: 100%;
    grid-template-columns: minmax(0, 860px) 330px;
    align-items: center;
    justify-content: center;
    gap: 36px;
    padding: 64px 32px 32px 16px;
  }
  .x {
    position: absolute;
    z-index: 5;
    top: 14px;
    right: 16px;
    display: grid;
    width: 44px;
    height: 44px;
    place-items: center;
    border-radius: 50%;
    background: rgb(var(--raised));
  }
  .stage {
    position: relative;
    display: flex;
    align-items: center;
    gap: 24px;
  }
  .hold {
    flex: 1;
    min-width: 0;
  }
  .nav {
    display: grid;
    width: 44px;
    height: 44px;
    flex: none;
    place-items: center;
    border-radius: 50%;
    color: rgb(var(--muted));
  }
  .nav:hover {
    background: rgb(var(--raised));
    color: rgb(var(--ink));
  }
  .count {
    position: absolute;
    top: calc(100% + 26px);
    left: 0;
    right: 0;
    text-align: center;
    font-size: 14px;
    color: rgb(var(--muted));
  }
  .side {
    display: grid;
    gap: 18px;
  }
  h2 {
    font-size: 24px;
    line-height: 1.15;
    font-weight: 700;
  }
  header p {
    margin-top: 6px;
    font-size: 14px;
    line-height: 1.5;
    color: rgb(var(--muted));
  }
  header b {
    color: rgb(var(--ink));
  }
  .eds {
    display: flex;
    gap: 8px;
  }
  .eds button {
    flex: 1;
    min-width: 0;
    padding: 7px 6px;
    border: 1px solid rgb(var(--line));
    border-radius: 8px;
    background: rgb(var(--surface));
    text-align: center;
    line-height: 1.3;
  }
  .eds b {
    display: block;
    color: var(--c);
  }
  small {
    font-size: 13px;
    line-height: 1.35;
    color: rgb(var(--muted));
  }
  .eds button[aria-pressed='true'] {
    border-color: var(--c);
    box-shadow: inset 0 0 0 1px var(--c);
  }
  .eds button:disabled {
    opacity: 0.55;
    border-style: dashed;
  }
  .use {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px;
    border-radius: 10px;
    background: rgb(var(--surface));
  }
  .use > div {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 8px;
  }
  .use :global(.btn) {
    width: 100%;
    height: auto;
    min-height: 40px;
    padding: 4px 8px;
    white-space: normal;
    line-height: 1.25;
  }
  .use :global(p) {
    font-size: 13px;
    line-height: 1.35;
  }
  .box {
    --u: 0.62px;
    position: relative;
    display: block;
    width: calc(149 * var(--u));
    height: calc(171 * var(--u));
    box-shadow: 0 8px 20px rgb(0 0 0 / 0.55);
  }
  .face {
    position: absolute;
    top: 0;
    left: calc(14 * var(--u));
    width: calc(135 * var(--u));
    height: 100%;
  }
  .replay {
    position: absolute;
    top: calc(100% + 20px);
    right: 68px;
    font-size: 14px;
    color: rgb(var(--muted));
  }
  .replay:hover {
    color: rgb(var(--ink));
    text-decoration: underline;
  }
  .mini {
    display: grid;
    flex: none;
    gap: 8px;
    justify-items: center;
  }
  .mini:hover small {
    color: rgb(var(--ink));
  }
  .wide {
    height: 44px;
  }
  .prog {
    display: grid;
    gap: 7px;
    padding-bottom: 10px;
    font-size: 14px;
    color: rgb(var(--muted));
  }
  .prog > i {
    display: block;
    height: 5px;
    overflow: hidden;
    border-radius: 9px;
    background: rgb(var(--raised));
  }
  .prog i i {
    display: block;
    height: 100%;
    border-radius: 9px;
    background: linear-gradient(90deg, #5b8cff, #a06bff);
  }
  .links > a {
    display: flex;
    width: 100%;
    height: 44px;
    align-items: center;
    gap: 11px;
    border-top: 1px solid rgb(var(--line));
    font-size: 15px;
    font-weight: 500;
  }
  .links > a:hover {
    background: rgb(var(--surface));
  }
  .links :global(svg) {
    color: rgb(var(--muted));
  }
  .links span.tabular {
    margin-left: auto;
    font-size: 14px;
    color: rgb(var(--muted));
  }
  @media (max-width: 980px) {
    .in {
      grid-template-columns: minmax(0, 560px);
      align-content: start;
      gap: 22px;
      padding: 76px 16px 28px;
    }
    .stage {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr) 44px;
      gap: 10px 0;
    }
    .hold {
      grid-area: 1 / 1 / 2 / 4;
    }
    .nav,
    .count {
      grid-row: 2;
    }
    .next {
      grid-column: 3;
    }
    .replay {
      position: static;
      grid-column: 1 / -1;
      justify-self: center;
    }
    .count {
      position: static;
      grid-column: 2;
      align-self: center;
    }
  }
</style>
