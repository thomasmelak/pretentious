<!-- The small line icons that sit beside words on buttons and fields. Decorative: the words say it. -->
<script lang="ts" module>
	const PATHS = {
		plus: 'M12 5v14M5 12h14',
		minus: 'M5 12h14',
		check: 'm5 12.5 4.5 4.5L19 7.5',
		close: 'M6 6l12 12M18 6 6 18',
		next: 'm9 5 7 7-7 7',
		trash: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5',
		search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20',
		bottle: 'M10 3h4M10.5 3v5L8 11.5V21h8v-9.5L13.5 8V3M8 14.5h8',
		shelf: 'M3 20h18M5 20v-8h5v8M7.5 12V8M14 20v-8h5v8M16.5 12V8',
		tag: 'M4 4h8l8.5 8.5-8 8L4 12zM8 8h.01',
		pencil: 'M15.5 4.5l4 4L8.5 19.5 4 20l.5-4.5z',
		refill: 'M19 12a7 7 0 1 1-2.2-5.1M17.5 3v4.5H13',
		undo: 'M5 12a7 7 0 1 0 2.2-5.1M6.5 3v4.5H11',
		list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
		shaker: 'M9 3h6l1 4H8zM7 7h10l-1.5 14h-7zM7.5 12h9',
		coins: 'M12 9.5c4.1 0 7-1.3 7-3s-2.9-3-7-3-7 1.3-7 3 2.9 3 7 3ZM5 6.5V12c0 1.7 2.9 3 7 3s7-1.3 7-3V6.5M5 12v5.5c0 1.7 2.9 3 7 3s7-1.3 7-3V12',
		shot: 'M7 5h10l-1.5 14h-7zM7.7 11h8.6',
		share: 'M12 15V3.5M8 7l4-3.5L16 7M6 11H5v9.5h14V11h-1',
		link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'
	};
	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>

<svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
	<path d={PATHS[name]} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
</svg>

<style>
	svg {
		flex: none;
		display: block;
	}
</style>
