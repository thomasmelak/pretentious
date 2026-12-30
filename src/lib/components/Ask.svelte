<!--
	The one place the app asks "are you sure?", in the look of the night. The large button is
	always the safe one. Escape, the back gesture and a tap outside also change nothing.
-->
<script lang="ts">
	import { asking, type Question } from '#lib/ask.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { theme } from '#lib/theme.svelte.ts';

	let { question }: { question: Question } = $props();

	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	let pressedOutside = false;

	$effect(() => {
		dialog?.showModal();
		// So a stray Enter or Space answers nothing.
		dialog?.focus();
	});
</script>

<!-- Closing by keyboard is the dialog's own Escape. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	tabindex="-1"
	aria-labelledby="{uid}-title"
	aria-describedby={question.text ? `${uid}-text` : undefined}
	onclose={() => asking.answer(false)}
	onpointerdown={(e) => (pressedOutside = e.target === dialog)}
	onclick={(e) => pressedOutside && e.target === dialog && asking.answer(false)}
>
	<div class="ask">
		<div class="medal" aria-hidden="true">
			{#if question.number !== undefined}
				<span class="number" class:long={question.number > 99}>{question.number}</span>
			{:else if question.icon}
				<Icon name={question.icon} size={38} />
			{:else}
				<img src={theme.current.mark} alt="" width="56" height="56" />
			{/if}
		</div>
		<h2 id="{uid}-title">{question.title}</h2>
		{#if question.text}<p id="{uid}-text">{question.text}</p>{/if}
		<div class="answers">
			<button type="button" class="btn primary" onclick={() => asking.answer(false)}>{question.no}</button>
			<button type="button" class="btn go" onclick={() => asking.answer(true)}>{question.yes}</button>
		</div>
	</div>
</dialog>

<style>
	dialog {
		width: min(calc(100% - 32px), 400px);
		max-height: 92dvh;
		padding: 0;
		overflow: auto;
		color: var(--vellum);
		background: var(--olive-raised);
		border: 1px solid var(--gilt);
		box-shadow: 0 24px 80px rgb(0 0 0 / 0.6);
	}
	dialog:focus {
		outline: none;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.72);
		backdrop-filter: blur(3px);
	}
	.ask {
		display: grid;
		justify-items: center;
		gap: 12px;
		padding: 30px 24px 24px;
		text-align: center;
		background: radial-gradient(circle at 50% 78px, color-mix(in srgb, var(--gilt) 22%, transparent), transparent 170px);
	}
	/* A dark disc with a bright rim: an eclipse, a feather's eye or a rosette, depending on the look. */
	.medal {
		display: grid;
		place-items: center;
		width: 104px;
		height: 104px;
		margin-bottom: 8px;
		border-radius: 50%;
		color: var(--gilt);
		background: var(--olive);
		border: 2px solid var(--gilt);
		box-shadow:
			0 0 0 6px var(--olive-raised),
			0 0 0 7px color-mix(in srgb, var(--gilt) 45%, transparent),
			0 0 34px 6px color-mix(in srgb, var(--gilt) 40%, transparent);
	}
	.number {
		font-family: var(--f-display);
		font-size: 60px;
		line-height: 1;
	}
	.long {
		font-size: 42px;
	}
	h2 {
		margin: 0;
		font-size: 30px;
		line-height: 1.15;
		text-wrap: balance;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
		font-size: 18px;
		line-height: 1.45;
		text-wrap: balance;
	}
	.answers {
		width: 100%;
		display: grid;
		gap: 10px;
		margin-top: 12px;
	}
	.answers .btn {
		width: 100%;
	}
	.primary {
		min-height: 60px;
		font-size: 16px;
	}
	.go {
		min-height: 48px;
		border-color: var(--line);
		color: var(--vellum);
	}
	.go:hover {
		border-color: var(--out);
		color: var(--out);
		background: none;
	}
	dialog[open] {
		animation: arrive 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	dialog[open]::backdrop {
		animation: dim 200ms ease-out;
	}
	dialog[open] .medal {
		animation: dawn 700ms ease-out;
	}
	@keyframes arrive {
		from {
			opacity: 0;
			transform: translateY(20px) scale(0.96);
		}
	}
	@keyframes dim {
		from {
			opacity: 0;
		}
	}
	@keyframes dawn {
		from {
			box-shadow:
				0 0 0 6px var(--olive-raised),
				0 0 0 7px transparent,
				0 0 0 0 transparent;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		dialog[open],
		dialog[open]::backdrop,
		dialog[open] .medal {
			animation: none;
		}
	}
</style>
