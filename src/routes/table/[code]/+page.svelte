<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { guest } from '#lib/guest.svelte.ts';

	// A table's QR code lands here. Keep the code on this phone and go to the menu, so a
	// reload or a shared screenshot of the menu does not carry the code along.
	$effect(() => {
		const code = page.params.code ?? '';
		untrack(() => guest.scanned(code));
		// A guest who already holds a place in the queue goes straight back to it.
		goto(untrack(() => guest.resume) ?? '#/', { replaceState: true });
	});
</script>
