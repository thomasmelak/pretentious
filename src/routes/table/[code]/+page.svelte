<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { guest } from '#lib/guest.svelte.ts';

	// A table's QR code lands here. Keep the code on this phone and go to the menu, so a
	// reload or a shared screenshot of the menu does not carry the code along.
	$effect(() => {
		guest.scanned(page.params.code ?? '');
		goto('#/', { replaceState: true });
	});
</script>
