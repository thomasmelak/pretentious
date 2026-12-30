<!--
	A popup. On a phone it rises from the bottom, within reach of the thumb; on a larger
	screen it sits in the middle. Escape, the back gesture, the cross and a tap outside
	all close it. Mount it to open it, and unmount it from `onclose`.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';

	interface Props {
		title: string;
		onclose: () => void;
		/** A picture beside the title. */
		icon?: Snippet;
		/** A line under the title. */
		sub?: Snippet;
		children: Snippet;
		/** Buttons that stay in view while the rest scrolls. */
		actions?: Snippet;
	}

	let { title, onclose, icon, sub, children, actions }: Props = $props();

	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	// Only a press that also starts outside closes it, so dragging over text does not.
	let pressedOutside = false;

	$effect(() => {
		dialog?.showModal();
		// Focus the sheet, not its first field, so a phone's keyboard stays down.
		dialog?.focus();
	});
</script>

<!-- Closing by keyboard is the dialog's own Escape. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	tabindex="-1"
	aria-labelledby="{uid}-title"
	{onclose}
	onpointerdown={(e) => (pressedOutside = e.target === dialog)}
	onclick={(e) => pressedOutside && e.target === dialog && dialog?.close()}
>
	<div class="sheet">
		<header>
			{#if icon}{@render icon()}{/if}
			<div class="title">
				<h2 id="{uid}-title">{title}</h2>
				{#if sub}{@render sub()}{/if}
			</div>
			<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}><Icon name="close" /></button>
		</header>
		<div class="content">{@render children()}</div>
		{#if actions}<footer>{@render actions()}</footer>{/if}
	</div>
</dialog>

<style>
	dialog {
		width: min(calc(100% - 32px), 480px);
		max-height: min(88dvh, 760px);
		padding: 0;
		overflow: hidden;
		color: var(--vellum);
		background: var(--olive-raised);
		border: 1px solid var(--line);
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.5);
	}
	dialog:focus {
		outline: none;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.65);
	}
	dialog[open] {
		animation: rise 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(28px);
		}
	}
	.sheet {
		display: flex;
		flex-direction: column;
		max-height: inherit;
	}
	header {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 16px 12px 14px 20px;
		border-bottom: 1px solid var(--line);
	}
	.title {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 3px;
	}
	h2 {
		margin: 0;
		font-size: 28px;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.close {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		align-self: start;
		color: var(--muted);
		background: none;
		border: 0;
		cursor: pointer;
	}
	.close:hover {
		color: var(--gilt);
	}
	.content {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
		padding: 18px 20px 22px;
		display: grid;
		gap: 22px;
		align-content: start;
	}
	footer {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 20px;
		border-top: 1px solid var(--line);
	}
	@media (max-width: 639px) {
		dialog {
			width: 100%;
			max-width: none;
			margin: auto 0 0;
			border-width: 1px 0 0;
		}
		footer {
			padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
		}
	}
	@media (prefers-reduced-motion: reduce) {
		dialog[open] {
			animation: none;
		}
	}
</style>
