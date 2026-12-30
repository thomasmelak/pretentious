<!--
	Passing the menu on: a code for a friend to scan from this phone, and the phone's own
	share list. It gives the plain menu, never the bar's signed ordering or queue code.
-->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import { toasts } from '#lib/toast.svelte.ts';

	let { name }: { name: string } = $props();

	let open = $state(false);
	let svg = $state('');
	let copied = $state(false);
	const url = location.origin + location.pathname;
	const canSend = typeof navigator.share === 'function';

	async function show() {
		open = true;
		copied = false;
		if (svg) return;
		// Fetched on the first tap, so the menu itself opens as fast as before.
		const { default: qrcode } = await import('qrcode-generator');
		const qr = qrcode(0, 'M');
		qr.addData(url);
		qr.make();
		svg = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
	}

	async function send() {
		try {
			await navigator.share({ title: name, text: `${name}: the drinks menu`, url });
		} catch {
			// Closing the share list without picking anyone is not a failure.
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(url);
			copied = true;
		} catch {
			open = false;
			toasts.push(`Copy this link: ${url}`, 'ok', 12000);
		}
	}
</script>

<button type="button" class="btn small share" onclick={show}><Icon name="share" size={17} /> Share the menu</button>

{#if open}
	<Sheet title="Share the menu" onclose={() => (open = false)}>
		<div class="body">
			<div class="qr" role="img" aria-label="QR code for the menu">{@html svg}</div>
			<p>Let a friend point their camera at this.</p>
		</div>
		{#snippet actions()}
			{#if canSend}
				<button type="button" class="btn primary" onclick={send}><Icon name="share" size={18} /> Send</button>
			{/if}
			<button type="button" class="btn" class:primary={!canSend} onclick={copy}>
				<Icon name={copied ? 'check' : 'link'} size={18} />
				<span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
			</button>
		{/snippet}
	</Sheet>
{/if}

<style>
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}
	.btn:not(.share) {
		flex: 1;
	}
	.share {
		margin-top: 14px;
		min-height: 44px;
	}
	.body {
		display: grid;
		justify-items: center;
		gap: 14px;
		text-align: center;
	}
	.qr {
		width: min(100%, 280px);
		aspect-ratio: 1;
		background: var(--paper);
		color: var(--on-paper);
	}
	.qr :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
