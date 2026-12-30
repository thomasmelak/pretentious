<script lang="ts">
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade, fly, scale, slide } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { botCheck, guest, orderLink, placeLink } from '#lib/guest.svelte.ts';
	import { GUEST_LIMITS, NAME_MAX } from '#lib/shared/guest.ts';
	import EventMark from '#lib/components/EventMark.svelte';
	import FlavourChart from '#lib/components/FlavourChart.svelte';
	import HoldPlace from '#lib/components/HoldPlace.svelte';
	import GlassIcon from '#lib/components/GlassIcon.svelte';
	import Peacock from '#lib/components/Peacock.svelte';
	import Rose from '#lib/components/Rose.svelte';
	import ProfileIcon from '#lib/components/ProfileIcon.svelte';
	import ShareMenu from '#lib/components/ShareMenu.svelte';
	import StrengthMeter from '#lib/components/StrengthMeter.svelte';
	import { eventDate, money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { FAMILIES, NO_FAMILY, PROFILES } from '#lib/shared/catalog.ts';
	import { listNames, menuChanges } from '#lib/shared/logic.ts';
	import { measures } from '#lib/shared/measure.ts';
	import { TASTES, type TasteShape } from '#lib/shared/taste.ts';
	import type { GuestOrderView, Payment, Profile, PublicMenu } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	type Item = PublicMenu['items'][number];

	/** What the bar says, in each look. */
	const ROSE_OPINIONS = [
		'Every rose has its thorns. Ours are in the bitters.',
		'Pressed, muddled, stirred. Never rushed.',
		'A rose by any other name would still be on this menu.',
		'This is what Addis tastes like after dark.',
		'Take your time. The petals will wait.'
	];
	const VOICE = {
		peacock: {
			choose: 'Let the peacock choose',
			decided: (name: string) => `The peacock has decided: the ${name}. Arguing is permitted, but futile.`,
			nothing: 'Nothing with that spirit in that mood tonight. The peacock suggests broadening your mind.',
			resting: 'No event is being poured right now. The peacock is resting.'
		},
		rosebar: {
			choose: 'Let the rose choose',
			decided: (name: string) => `The rose has chosen: the ${name}. It rarely changes its mind.`,
			nothing: 'Nothing with that spirit in that mood tonight. Try another petal.',
			resting: 'No event is being poured right now. The rose is resting.'
		}
	};
	const voice = $derived(VOICE[theme.current.brand]);

	const OPINIONS = [
		'Yes, I know. Stunning.',
		'The fan is for admiring, not for touching.',
		'I have opinions about your order. They are correct.',
		'Every feather, measured to the quarter-ounce.',
		'You may approach the bar.',
		'Shaken or stirred is not a preference. It is a philosophy.',
		'Do take your time. I certainly do.'
	];

	let menu = $state<PublicMenu | null>(null);
	let failed = $state(false);

	let peacock = $state<{ ruffle: () => void }>();
	let opinion = $state('');
	let opinionTimer: ReturnType<typeof setTimeout> | undefined;
	let lastOpinion = -1;

	// Like the website's "Find your drink": a spirit and a mood.
	let spiritPick = $state<string>('all');
	let moodPick = $state<Profile | 'all'>('all');
	const PROFILE_BY_ID = new Map(PROFILES.map((p) => [p.id, p]));
	const SPIRIT_GROUPS = [...FAMILIES, { id: 'none', label: NO_FAMILY }];
	const spiritKey = (item: Item) => item.spirit ?? 'none';
	let open = $state<string | null>(null);
	let spotlight = $state<string | null>(null);
	let choosing = $state(false);

	// Ordering from the guest's own phone: only with a table code, checked by the server.
	let round = $state<Record<string, number>>({});
	let roundDialog = $state<HTMLDialogElement>();
	let guestName = $state('');
	let payment = $state<Payment>('digital');
	let sending = $state(false);
	let sendError = $state('');
	let myOrders = $state<GuestOrderView[]>([]);
	// The invisible bot check, when the bar has switched it on.
	let checkBox = $state<HTMLDivElement>();
	let checkAnswer = $state('');
	let resetCheck: (() => void) | undefined;

	const ordering = $derived(menu?.ordering);
	const canQueue = $derived(Boolean(menu?.queue));
	/** This phone's number has been called: only now can it order, on the strength of its place. */
	const turn = $derived(menu?.queue && guest.resume && guest.place?.view?.choose ? guest.place.view : null);
	const canOrder = $derived(Boolean(turn || (ordering?.ok && !ordering.queue)));
	const table = $derived(!turn && ordering?.ok ? ordering.table : '');
	const roundLines = $derived(
		(menu?.items ?? []).filter((i) => round[i.id] > 0).map((item) => ({ item, qty: round[item.id] }))
	);
	const roundCount = $derived(roundLines.reduce((n, l) => n + l.qty, 0));
	const roundTotal = $derived(
		roundLines.reduce((sum, l) => sum + Math.round(l.item.price * 100) * l.qty, 0) / 100
	);
	const onTheWay = $derived(myOrders.filter((o) => !o.declined && o.status !== 'served'));

	// Every category the bar sends gets its own tab, and the filters work inside the open one.
	const categoryOf = (item: Item) => item.category ?? 'Drinks';
	let tabPick = $state('');
	const tabs = $derived([...new Set((menu?.items ?? []).map(categoryOf))]);
	const tab = $derived(tabs.includes(tabPick) ? tabPick : tabs[0]);
	const items = $derived((menu?.items ?? []).filter((i) => categoryOf(i) === tab));
	/** Shots are mostly poured alike: then the size and price are said once, above the list. */
	const allShots = $derived(items.length > 0 && items.every((i) => i.shot));
	const oneSize = $derived(allShots && items.every((i) => i.shot?.ml === items[0].shot?.ml));
	const onePrice = $derived(allShots && items.every((i) => i.price === items[0].price));
	/** An allergy warning in a drink's note, such as "Contains almonds". */
	const warning = (note: string) => note.match(/\bcontains [^.!]+/i)?.[0];
	const inVoice = (note: string) =>
		theme.current.brand === 'rosebar' ? note.replace(/the peacock/gi, 'the rose') : note;
	const currency = $derived(menu?.currency ?? 'ETB');
	const openBar = $derived(Boolean(menu?.event?.openBar));
	const spirits = $derived(SPIRIT_GROUPS.filter((g) => items.some((i) => spiritKey(i) === g.id)));
	const moods = $derived(PROFILES.filter((p) => items.some((i) => i.profile === p.id)));
	// A pick only counts while the open tab has something for it.
	const spirit = $derived(spirits.some((s) => s.id === spiritPick) ? spiritPick : 'all');
	const mood = $derived(moods.some((m) => m.id === moodPick) ? moodPick : 'all');
	const shown = $derived(
		items.filter((i) => (spirit === 'all' || spiritKey(i) === spirit) && (mood === 'all' || i.profile === mood))
	);
	const groups = $derived(
		allShots
			? [{ id: 'shots', label: '', items: shown }].filter((g) => g.items.length)
			: SPIRIT_GROUPS.map((g) => ({ ...g, items: shown.filter((i) => spiritKey(i) === g.id) })).filter(
					(g) => g.items.length
				)
	);
	async function load() {
		let next: PublicMenu;
		try {
			next = await api.menu(guest.code ?? undefined);
			failed = false;
		} catch {
			failed = true;
			return;
		}
		const previous = menu;
		menu = next;
		theme.use(next.theme);
		if (!previous) round = guest.savedRound(next.event?.name);
		if (previous && previous.event?.name === next.event?.name) {
			announce(menuChanges(previous, next));
		}
		// A drink that has run out cannot stay in anyone's order.
		for (const id of Object.keys(round)) {
			if (!next.items.some((i) => i.id === id)) delete round[id];
		}
		loadMine();
	}

	/** The orders this phone placed tonight, and where they are. */
	async function loadMine() {
		const views = await Promise.all(
			guest.orders.map((o) => api.guestView(o.id, o.key).then((r) => r.order, () => null))
		);
		myOrders = views.filter((v): v is GuestOrderView => v !== null);
	}

	// A guest's order is only kept on their own phone, for the event they started it at.
	$effect(() => {
		if (menu) guest.keepRound(menu.event?.name, $state.snapshot(round));
	});

	// Lift the toasts clear of the order tray.
	$effect(() => {
		document.body.style.setProperty('--tray', roundCount && canOrder ? '76px' : '0px');
		return () => document.body.style.removeProperty('--tray');
	});

	function bump(id: string, by: number) {
		if (by > 0 && roundCount >= GUEST_LIMITS.drinksPerOrder) {
			toasts.push(`Up to ${GUEST_LIMITS.drinksPerOrder} drinks an order, please. Order bigger rounds at the bar.`);
			return;
		}
		const next = Math.max(0, (round[id] ?? 0) + by);
		if (next === 0) delete round[id];
		else round[id] = next;
		if (roundCount === 0) roundDialog?.close();
	}

	/** Load the bot check once the guest opens their order, if the bar uses one. */
	function startCheck() {
		const siteKey = menu?.keys?.check;
		if (!siteKey || !checkBox || resetCheck) return;
		resetCheck = botCheck(checkBox, siteKey, (answer) => (checkAnswer = answer));
	}

	function review() {
		sendError = '';
		roundDialog?.showModal();
		startCheck();
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (sending || roundCount === 0) return;
		if (turn) return sendForPlace();
		if (!guest.code) return;
		const honeypot = (e.currentTarget as HTMLFormElement).elements.namedItem('website') as HTMLInputElement | null;
		sending = true;
		sendError = '';
		try {
			const { order, key } = await api.guestOrder({
				code: guest.code,
				payment: openBar ? 'open' : payment,
				lines: roundLines.map((l) => ({ recipeId: l.item.id, qty: l.qty })),
				name: guestName,
				device: guest.device,
				...(checkAnswer ? { check: checkAnswer } : {}),
				...(honeypot?.value ? { website: honeypot.value } : {})
			});
			guest.remember(order, key);
			round = {};
			roundDialog?.close();
			goto(orderLink(order.id, key));
		} catch (err) {
			sendError = err instanceof Error ? err.message : 'That did not go through. Try again.';
			resetCheck?.();
		} finally {
			sending = false;
		}
	}

	/** Called from the queue: the order goes to the bar under the number this phone holds. */
	async function sendForPlace() {
		if (!guest.place) return;
		const { id, key } = guest.place;
		sending = true;
		sendError = '';
		try {
			const lines = roundLines.map((l) => ({ recipeId: l.item.id, qty: l.qty }));
			const { place } = await api.placeOrder({ id, key, lines });
			guest.rememberPlace(place, key);
			round = {};
			roundDialog?.close();
			goto(placeLink(id, key));
		} catch (err) {
			sendError = err instanceof Error ? err.message : 'That did not go through. Try again.';
		} finally {
			sending = false;
		}
	}

	const stage = (o: GuestOrderView) =>
		o.status === 'pending'
			? 'waiting for the bar to accept'
			: o.status === 'waiting'
				? 'being made'
				: o.status === 'ready'
					? 'ready'
					: 'served';

	function announce({ gone, back }: { gone: string[]; back: string[] }) {
		if (gone.length) {
			toasts.push(
				`The ${listNames(gone)} ${gone.length > 1 ? 'have' : 'has'} just left the menu. Our condolences.`,
				'out',
				6000
			);
		}
		if (back.length) {
			toasts.push(`The ${listNames(back)} ${back.length > 1 ? 'are' : 'is'} back. Order is restored.`, 'ok', 6000);
		}
	}

	// Back after closing the tab, or a phone that died: pick up at the place in the queue.
	onMount(() => {
		if (!guest.shownPlace && guest.resume) goto(guest.resume, { replaceState: true });
	});

	// The menu follows the bar: when an ingredient runs out, its drinks leave within seconds.
	$effect(() => {
		load();
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') load();
		}, 15_000);
		const onVisible = () => document.visibilityState === 'visible' && load();
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	/** The tastes a drink leads with, in words: "Sour, sweet and a little herbal." */
	function tasteLine(taste: TasteShape): string {
		const strong = TASTES.filter((t) => taste[t.id] >= 0.5).sort((a, b) => taste[b.id] - taste[a.id]);
		const hint = TASTES.filter((t) => taste[t.id] >= 0.2 && taste[t.id] < 0.5);
		const words = strong.map((t) => t.label.toLowerCase());
		if (hint.length) words.push(`a little ${hint.map((t) => t.label.toLowerCase()).join(' and ')}`);
		if (!words.length) return 'Clean and dry.';
		const line = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
		return line[0].toUpperCase() + line.slice(1) + '.';
	}

	function opine() {
		let n = lastOpinion;
		const lines = theme.current.brand === 'rosebar' ? ROSE_OPINIONS : OPINIONS;
		while (n === lastOpinion) n = Math.floor(Math.random() * lines.length);
		lastOpinion = n;
		say(lines[n]);
	}

	function say(text: string) {
		opinion = text;
		clearTimeout(opinionTimer);
		opinionTimer = setTimeout(() => (opinion = ''), 5000);
	}

	const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	/** Let the peacock pick: run a light along the menu, slow down, and land on one drink. */
	async function choose() {
		if (choosing || shown.length === 0) return;
		const pool = shown;
		const winner = pool[Math.floor(Math.random() * pool.length)];
		choosing = true;
		open = null;
		peacock?.ruffle();
		if (calm(1) && pool.length > 1) {
			const laps = Math.max(8, Math.min(16, pool.length * 2));
			let at = Math.floor(Math.random() * pool.length);
			for (let step = 0; step < laps; step++) {
				at = (at + 1) % pool.length;
				spotlight = pool[at].id;
				await wait(70 + step * step * 1.6);
			}
		}
		spotlight = winner.id;
		open = winner.id;
		choosing = false;
		say(voice.decided(winner.name));
		document
			.getElementById(`drink-${winner.id}`)
			?.scrollIntoView({ block: 'center', behavior: calm(1) ? 'smooth' : 'auto' });
		await wait(2600);
		if (spotlight === winner.id) spotlight = null;
	}
</script>

<svelte:head>
	<title>{menu?.event ? `${menu.event.name} · ` : ''}{theme.current.name}</title>
</svelte:head>

<main class="wrap menu" class:has-round={roundCount > 0 && canOrder}>
	<div class="hero">
		{#if theme.current.event}
			<EventMark name={menu?.event?.name ?? ''} logo={menu?.event?.logo} byline={menu?.event?.byline} />
		{:else if theme.current.brand === 'rosebar'}
			<div class="bird rose"><Rose bind:this={peacock} onruffle={opine} /></div>
		{:else}
			<div class="bird"><Peacock bind:this={peacock} onruffle={opine} /></div>
		{/if}
		{#if menu?.event && !theme.current.event}<EventMark {...menu.event} />{/if}
		<p class="opinion note" aria-live="polite">
			{#key opinion}
				<span in:fade={{ duration: calm(400) }}>{opinion || ' '}</span>
			{/key}
		</p>
	</div>

	{#if menu?.event}
		<header>
			<p class="eyebrow">
				{menu.event.date ? eventDate(menu.event.date) : "Tonight's menu"}
			</p>
			<h1>{menu.event.name}</h1>
			{#if openBar}
				<p class="open-bar">Open bar. Tonight the drinks are on the house.</p>
			{/if}
			{#if canOrder}
				<p class="ordering">
					{turn
						? `Number ${turn.number}, it is your turn.`
						: table
							? `Ordering for ${table}.`
							: 'Order here, collect at the bar.'} Tap + to add a drink{turn ? ', then send your order' : ''}.
				</p>
			{:else if ordering && !ordering.ok && !canQueue}
				<p class="ordering off">{ordering.reason}</p>
			{/if}
			<ShareMenu name={menu.event.name} />
		</header>

		{#if canQueue || guest.resume}<HoldPlace open={canQueue} checkKey={menu.keys?.check} />{/if}

		{#if onTheWay.length}
			<ul class="mine" aria-label="Your orders">
				{#each onTheWay as o (o.id)}
					{@const key = guest.keyOf(o.id)}
					<li>
						<a href={key ? orderLink(o.id, key) : '#/'} class:ready={o.status === 'ready'}>
							<span class="eyebrow">Your order {o.number}</span>
							<b>{stage(o)}</b>
						</a>
					</li>
				{/each}
			</ul>
		{/if}

		{#if items.length}
			<div class="tools">
				<div class="bar">
					{#if tabs.length > 1}
						<div class="tabs" role="group" aria-label="Menu">
							{#each tabs as t (t)}
								<button
									type="button"
									class="tab"
									aria-pressed={tab === t}
									disabled={choosing}
									onclick={() => {
										tabPick = t;
										open = null;
									}}
								>
									{t}
								</button>
							{/each}
						</div>
					{/if}
					<button type="button" class="btn small decide" onclick={choose} disabled={choosing || !shown.length}>
						{choosing ? 'Deliberating' : voice.choose}
					</button>
				</div>
				<div class="chips">
					<div role="group" aria-label="Pick a spirit">
						<button type="button" class="chip" aria-pressed={spirit === 'all'} onclick={() => (spiritPick = 'all')}>
							Any spirit
						</button>
						{#each spirits as sp (sp.id)}
							<button
								type="button"
								class="chip"
								aria-pressed={spirit === sp.id}
								onclick={() => (spiritPick = sp.id)}
							>
								{sp.label}
							</button>
						{/each}
					</div>
					<div role="group" aria-label="Pick a mood">
						<button type="button" class="chip" aria-pressed={mood === 'all'} onclick={() => (moodPick = 'all')}>
							Any mood
						</button>
						{#each moods as m (m.id)}
							<button type="button" class="chip" aria-pressed={mood === m.id} onclick={() => (moodPick = m.id)}>
								<ProfileIcon profile={m.id} size={18} />
								{m.label}
							</button>
						{/each}
					</div>
				</div>
			</div>

			{#if oneSize || (onePrice && !openBar)}
				<p class="terms">
					{#if oneSize}<span>{items[0].shot?.ml} ml each</span>{/if}
					{#if onePrice && !openBar}<span class="price">{money(items[0].price, currency)}</span>{/if}
				</p>
			{/if}

			{#each groups as group (group.id)}
				<section class="group" in:fade={{ duration: calm(300) }}>
					{#if group.label}
						<h2 class="group-head">
							<span>{group.label}</span>
							<span class="count">{group.items.length}</span>
						</h2>
					{/if}
					<ul class="drinks">
						{#each group.items as item (item.id)}
							{@const profile = PROFILE_BY_ID.get(item.profile)}
							{@const warn = item.shot && warning(item.note)}
							<li
								id={`drink-${item.id}`}
								class:open={open === item.id}
								class:lit={spotlight === item.id}
								class:shot={item.shot}
								style:--drink={item.color}
								animate:flip={{ duration: calm(450) }}
								in:fly={{ y: 18, duration: calm(450) }}
								out:fade={{ duration: calm(200) }}
							>
								<div class="top">
									<GlassIcon glass={item.glass} size={item.shot ? 34 : 42} color={item.color} fizz={item.profile === 'long'} />
									<div class="what">
										{#if !item.shot}<p class="eyebrow">{item.style}</p>{/if}
										<h3>
											<button
												type="button"
												class="toggle"
												aria-expanded={open === item.id}
												aria-controls={`more-${item.id}`}
												onclick={() => (open = open === item.id ? null : item.id)}
											>
												{item.shot?.of ?? item.name}
											</button>
										</h3>
										{#if warn}<p class="warn">{warn}</p>{/if}
										{#if !item.shot}<p class="note">{inVoice(item.note)}</p>{/if}
										<div class="facts">
											{#if item.shot && !oneSize}<span class="ml">{item.shot.ml} ml</span>{/if}
											{#if profile}
												<span class="profile"><ProfileIcon profile={profile.id} size={18} /> {profile.label}</span>
											{/if}
											{#if item.abv !== undefined}<StrengthMeter abv={item.abv} />{/if}
										</div>
									</div>
									<div class="side">
										{#if !openBar && !onePrice}<span class="price">{money(item.price, currency)}</span>{/if}
										{#if item.taste && open !== item.id}
											<button
												type="button"
												class="mini-taste"
												aria-label={`How ${item.name} tastes`}
												onclick={() => (open = item.id)}
											>
												<FlavourChart taste={item.taste} size={44} name={item.name} />
											</button>
										{/if}
										{#if canOrder}
											{@const qty = round[item.id] ?? 0}
											<button
												type="button"
												class="add"
												class:has={qty > 0}
												aria-label={`Add a ${item.name} to your order${qty ? `, ${qty} so far` : ''}`}
												onclick={() => bump(item.id, 1)}
											>
												{#key qty}
													<span in:scale={{ start: 0.4, duration: calm(250) }}>{qty || '+'}</span>
												{/key}
											</button>
										{/if}
									</div>
								</div>
								{#if open === item.id}
									<div id={`more-${item.id}`} class="more" transition:slide={{ duration: calm(350) }}>
										{#if item.shot}<p class="note">{inVoice(item.note)}</p>{/if}
										{#if item.taste}
											<div class="taste">
												<FlavourChart taste={item.taste} size={280} name={item.name} />
												<div>
													<p class="eyebrow">How it tastes</p>
													<p class="tastes">{tasteLine(item.taste)}</p>
													<p class="eyebrow">How strong</p>
													<StrengthMeter abv={item.abv} detail />
												</div>
											</div>
										{/if}
										<table>
											<caption class="eyebrow">In the glass</caption>
											<tbody>
												{#each item.ingredients as ing (ing.name)}
													{@const [first, second] = measures(ing.amount, ing.each)}
													<tr>
														<th scope="row">{ing.name}{ing.optional ? ' (optional)' : ''}</th>
														<td>{first}</td>
														<td class="alt">{second ?? ''}</td>
													</tr>
												{/each}
											</tbody>
										</table>
										{#if item.method}
											<p><span class="eyebrow">How we make it</span><br />{item.method}</p>
										{/if}
										{#if item.glass || item.garnish}
											<p>
												<span class="eyebrow">Served</span><br />
												{[item.glass, item.garnish && item.garnish[0].toLowerCase() + item.garnish.slice(1)].filter(Boolean).join(', with ')}
											</p>
										{/if}
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				</section>
			{:else}
				<p class="note center">{voice.nothing}</p>
			{/each}
		{:else}
			<p class="note center">
				The bar is between bottles. Give us a moment, perfection is being restocked.
			</p>
		{/if}
	{:else if menu}
		<p class="note center">{voice.resting}</p>
	{:else if failed}
		<p class="note center">The menu is taking a moment to arrive. It will appear here shortly.</p>
	{/if}

	<footer>
		<a href="#/bar" class="eyebrow">Behind the bar</a>
	</footer>
</main>

{#if roundCount > 0 && canOrder}
	<div class="tray" transition:fly={{ y: 90, duration: calm(350) }}>
		<div class="wrap tray-in">
			<p>
				<span class="eyebrow">Your order</span>
				<b>
					{roundCount}
					{roundCount === 1 ? 'drink' : 'drinks'}{openBar ? '' : ` · ${money(roundTotal, currency)}`}
				</b>
			</p>
			<button type="button" class="btn primary" onclick={review}>Review and send</button>
		</div>
	</div>
{/if}

<dialog bind:this={roundDialog} aria-labelledby="round-title">
	<form onsubmit={send}>
		<p class="eyebrow">{turn ? `Number ${turn.number}` : table ? `For ${table}` : 'Collect at the bar'}</p>
		<h2 id="round-title">Your order</h2>
		<ul>
			{#each roundLines as line (line.item.id)}
				<li>
					<span class="name">{line.item.name}</span>
					<span class="qty">
						<button
							type="button"
							class="btn small quiet"
							aria-label={`One fewer ${line.item.name}`}
							onclick={() => bump(line.item.id, -1)}>−</button
						>
						<b>{line.qty}</b>
						<button
							type="button"
							class="btn small quiet"
							aria-label={`One more ${line.item.name}`}
							onclick={() => bump(line.item.id, 1)}>+</button
						>
					</span>
					{#if !openBar}<span class="price">{money(line.item.price * line.qty, currency)}</span>{/if}
				</li>
			{/each}
		</ul>
		{#if !openBar}
			<p class="spread total">
				<span class="eyebrow">Total</span>
				<b class="price">{money(roundTotal, currency)}</b>
			</p>
		{/if}
		{#if !openBar && table}
			<fieldset class="pay">
				<legend>You pay when your drinks arrive</legend>
				<label><input type="radio" bind:group={payment} value="digital" /> Card or phone</label>
				<label><input type="radio" bind:group={payment} value="cash" /> Cash</label>
			</fieldset>
		{/if}
		{#if !turn}
			<label class="name-field">
				<span>{table ? 'A name' : 'A name for the bartender to call'} <i>(optional)</i></span>
				<input bind:value={guestName} maxlength={NAME_MAX} autocomplete="nickname" placeholder={table ? 'So we find you' : 'Or just listen for your number'} />
			</label>
		{/if}
		<!-- People never see this field. Bots fill it in. -->
		<label class="hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off" /></label>
		<div bind:this={checkBox}></div>
		{#if sendError}<p class="error" role="alert">{sendError}</p>{/if}
		<p class="muted small">
			{#if turn}
				Come to the bar{openBar ? '' : ' to pay'} and show number {turn.number}. We make your drinks then.
			{:else if table}
				{openBar ? 'On the house. ' : ''}Your drinks come to {table}. We will tell you on this phone
				when they are ready.
			{:else}
				You get an order number. Come to the bar within {ordering?.ok ? ordering.holdMinutes : 30} minutes, show it
				{openBar ? '' : 'and pay '}and we make your drinks then.
			{/if}
		</p>
		<div class="row">
			<button class="btn primary" disabled={sending || roundCount === 0}>
				{sending ? 'Sending' : 'Send to the bar'}
			</button>
			<button type="button" class="btn quiet" onclick={() => roundDialog?.close()}>Keep browsing</button>
		</div>
	</form>
</dialog>

<style>
	.open-bar {
		display: inline-block;
		margin-top: 10px;
		padding: 6px 14px 4px;
		border: 1px solid var(--gilt);
		color: var(--gilt);
		font-size: 14px;
		font-weight: 600;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}
	.menu {
		max-width: 720px;
		padding-block: 8px 32px;
	}
	.hero {
		text-align: center;
	}
	.bird {
		width: min(100%, 150px);
		margin: 0 auto;
	}
	.bird.rose {
		width: min(100%, 140px);
		margin-block: 4px;
	}
	:global(:root[data-theme='eclipse']) dialog :is(.eyebrow, .muted, .btn.quiet) {
		color: #5c4526;
	}
	.opinion {
		min-height: 1.4em;
		margin: 6px auto 16px;
		color: var(--gilt);
	}
	header {
		text-align: center;
		padding-bottom: 20px;
	}
	header h1 {
		margin-top: 8px;
	}

	.tools {
		display: grid;
		gap: 12px;
		padding: 14px 0 0;
		border-top: 1px solid var(--line);
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 20px;
	}
	.tab {
		font: inherit;
		font-family: var(--f-display);
		font-size: 26px;
		line-height: 1.2;
		min-height: 44px;
		padding: 4px 0;
		color: var(--muted);
		background: none;
		border: 0;
		border-bottom: 3px solid transparent;
		cursor: pointer;
	}
	.tab[aria-pressed='true'] {
		color: var(--heading);
		border-bottom-color: var(--gilt);
	}
	/* One line of filters. It scrolls sideways when the bar has many. */
	.chips {
		display: flex;
		gap: 20px;
		margin-inline: -16px;
		padding: 2px 16px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.chips > div {
		display: flex;
		flex: none;
		gap: 6px;
	}
	.chip {
		font: inherit;
		font-size: 14px;
		white-space: nowrap;
		color: var(--vellum);
		background: none;
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 8px 11px 6px;
		min-height: 40px;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		cursor: pointer;
		transition:
			background 200ms,
			color 200ms,
			border-color 200ms,
			transform 150ms;
	}
	.chip :global(.profile-icon) {
		color: var(--gilt);
	}
	.chip:hover {
		border-color: var(--gilt);
		transform: translateY(-2px);
	}
	.chip[aria-pressed='true'] {
		background: var(--gilt-fill);
		border-color: var(--gilt-fill);
		color: var(--on-gilt);
	}
	.chip[aria-pressed='true'] :global(.profile-icon) {
		color: var(--ink);
	}
	.decide {
		min-height: 40px;
		margin-left: auto;
		padding-inline: 10px;
		letter-spacing: 0.02em;
	}
	.group-head {
		display: flex;
		align-items: baseline;
		gap: 12px;
		padding: 14px 0 6px;
		border-bottom: 1px solid var(--gilt);
		font-size: 24px;
	}
	.group-head .count {
		font-family: var(--f-sans);
		font-size: 14px;
		color: var(--muted);
	}
	.terms {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		padding: 14px 0 8px;
		border-bottom: 1px solid var(--gilt);
		font-size: 17px;
		color: var(--muted);
	}
	.terms .price {
		font-size: 22px;
	}
	.warn {
		font-size: 15px;
		color: var(--vellum);
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 14px;
	}
	.facts .ml {
		font-size: 14px;
		color: var(--muted);
	}
	.profile {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--gilt);
		font-size: 14px;
		letter-spacing: 0.04em;
	}

	.drinks {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.drinks li {
		position: relative;
		padding: 12px;
		margin-inline: -12px;
		border-bottom: 1px solid var(--line);
		transition:
			background 300ms,
			box-shadow 300ms;
	}
	.drinks li:hover,
	.drinks li.open {
		background: color-mix(in srgb, var(--gilt) 5%, transparent);
	}
	.drinks li.lit {
		background: color-mix(in srgb, var(--gilt) 14%, transparent);
		box-shadow: inset 3px 0 0 var(--gilt);
	}
	.top {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 10px;
		align-items: start;
	}
	.shot .top {
		align-items: center;
	}
	.shot .top :global(.glass) {
		margin-top: 0;
	}
	.shot .side {
		grid-auto-flow: column;
		align-items: center;
	}
	.drinks li.shot {
		padding-block: 7px;
	}
	.top :global(.glass) {
		margin-top: 8px;
		transition: transform 400ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	li:hover .top :global(.glass),
	li.open .top :global(.glass),
	li.lit .top :global(.glass) {
		transform: rotate(-8deg) translateY(-2px);
	}
	.group {
		margin-top: 0;
	}
	.what .note {
		font-size: 18px;
		line-height: 1.2;
	}
	.what {
		display: grid;
		gap: 2px;
	}
	h3 {
		font-size: 25px;
		line-height: 1.15;
	}
	.toggle {
		all: unset;
		cursor: pointer;
	}
	/* The whole row opens the drink, while the add button stays on top. */
	.toggle::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	.toggle:focus-visible {
		outline: 2px solid var(--peacock);
		outline-offset: 3px;
	}
	.side {
		display: grid;
		justify-items: end;
		gap: 4px;
	}
	.side .price {
		font-size: 20px;
	}
	.mini-taste {
		all: unset;
		display: block;
		cursor: pointer;
		border-radius: 50%;
	}
	.mini-taste:focus-visible {
		outline: 2px solid var(--peacock);
		outline-offset: 2px;
	}
	.taste {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 24px;
		margin: 4px 0 18px;
	}
	.taste > div {
		display: grid;
		gap: 4px;
		min-width: 160px;
		flex: 1;
	}
	.taste .tastes {
		margin-bottom: 10px;
		font-size: 17px;
		color: var(--vellum);
	}
	.more {
		margin: 0;
		padding: 16px 0 0 62px;
		display: grid;
		gap: 12px;
	}
	.more table {
		border-collapse: collapse;
		width: 100%;
		max-width: 460px;
	}
	.more caption {
		text-align: left;
		margin-bottom: 4px;
	}
	.more th {
		text-align: left;
		font-weight: 400;
		padding: 5px 12px 4px 0;
		border-bottom: 1px solid var(--line);
	}
	.more td {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
		color: var(--gilt);
		padding: 5px 0 4px 12px;
		border-bottom: 1px solid var(--line);
	}
	.more td.alt {
		color: var(--muted);
		font-size: 15px;
	}
	.drinks li {
		border-left: 0 solid var(--drink);
	}
	.drinks li.open {
		box-shadow: inset 3px 0 0 var(--drink);
	}
	.center {
		text-align: center;
		padding: 40px 0;
	}
	footer {
		text-align: center;
		margin-top: 40px;
	}
	footer a {
		text-decoration: none;
		opacity: 0.7;
	}

	.menu.has-round {
		padding-bottom: 130px;
	}
	.add {
		position: relative;
		z-index: 1;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 1px solid var(--gilt);
		background: transparent;
		color: var(--gilt);
		font: inherit;
		font-size: 20px;
		font-weight: 600;
		line-height: 1;
		display: grid;
		place-items: center;
		cursor: pointer;
		transition:
			background 200ms,
			transform 150ms;
	}
	.add span {
		display: block;
		padding-top: 3px;
	}
	.add:hover {
		background: color-mix(in srgb, var(--gilt) 15%, transparent);
	}
	.add:active {
		transform: scale(0.9);
	}
	.add.has {
		background: var(--gilt-fill);
		color: var(--on-gilt);
	}
	.tray {
		position: fixed;
		inset: auto 0 0 0;
		z-index: 20;
		background: var(--olive-deep);
		border-top: 1px solid var(--gilt);
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}
	.tray-in {
		max-width: 720px;
		min-height: 76px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.tray p {
		display: grid;
	}
	.tray b {
		font-weight: 400;
		font-size: 19px;
		color: var(--gilt);
	}

	dialog {
		width: min(calc(100% - 32px), 460px);
		background: var(--vellum);
		color: var(--ink);
		border: 0;
		padding: 28px 24px 24px;
	}
	dialog::backdrop {
		background: rgb(20 24 12 / 0.75);
	}
	dialog[open] {
		animation: rise 300ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(20px);
		}
	}
	dialog .eyebrow,
	dialog .muted {
		color: #5a5f48;
	}
	dialog h2 {
		color: var(--ink);
		font-size: 34px;
		margin-bottom: 10px;
	}
	dialog ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	dialog li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px 12px;
		padding: 12px 0;
		border-bottom: 1px solid #cdbf9f;
	}
	dialog li .name {
		grid-column: 1 / -1;
		font-family: var(--f-display);
		font-size: 24px;
		line-height: 1.2;
	}
	dialog .qty {
		display: inline-flex;
		align-items: center;
		gap: 14px;
	}
	dialog .qty .btn {
		min-width: 40px;
		font-size: 18px;
		color: var(--ink);
		border-color: #cdbf9f;
	}
	dialog .price {
		color: var(--gilt-deep);
	}
	dialog .total {
		padding: 14px 0 6px;
	}
	dialog .total b {
		font-family: var(--f-display);
		font-weight: 400;
		font-size: 32px;
	}
	dialog .small {
		font-size: 15px;
		margin-bottom: 18px;
	}
	dialog .btn.primary {
		background: var(--olive);
		border-color: var(--olive);
		color: var(--gilt);
	}
	dialog .btn.quiet {
		color: #5a5f48;
		border-color: #cdbf9f;
	}
	@media (prefers-reduced-motion: reduce) {
		dialog[open] {
			animation: none;
		}
	}

	/* Rosebar's order sheet uses its own surfaces, in both its light and dark looks. */
	:global(:root[data-theme^='rosebar']) dialog {
		background: var(--olive-raised);
		color: var(--vellum);
		border: 1px solid var(--line);
	}
	:global(:root[data-theme^='rosebar']) dialog::backdrop {
		background: rgb(0 0 0 / 0.7);
	}
	:global(:root[data-theme^='rosebar']) dialog h2,
	:global(:root[data-theme^='rosebar']) dialog .pay label,
	:global(:root[data-theme^='rosebar']) dialog .qty .btn {
		color: var(--heading);
	}
	:global(:root[data-theme^='rosebar']) dialog .eyebrow,
	:global(:root[data-theme^='rosebar']) dialog .muted,
	:global(:root[data-theme^='rosebar']) dialog fieldset.pay legend,
	:global(:root[data-theme^='rosebar']) dialog .name-field,
	:global(:root[data-theme^='rosebar']) dialog .btn.quiet {
		color: var(--muted);
	}
	:global(:root[data-theme^='rosebar']) dialog li,
	:global(:root[data-theme^='rosebar']) dialog .qty .btn,
	:global(:root[data-theme^='rosebar']) dialog .btn.quiet {
		border-color: var(--line);
	}
	:global(:root[data-theme^='rosebar']) dialog .price {
		color: var(--gilt);
	}
	:global(:root[data-theme^='rosebar']) dialog .btn.primary {
		background: var(--gilt-fill);
		border-color: var(--gilt-fill);
		color: var(--on-gilt);
	}
	:global(:root[data-theme^='rosebar']) dialog .pay input {
		accent-color: var(--gilt-fill);
	}
	:global(:root[data-theme^='rosebar']) dialog .name-field input {
		color: var(--vellum);
		background: var(--olive-deep);
		border-color: var(--line);
	}
	.ordering {
		margin-top: 14px;
		color: var(--gilt);
		font-size: 15px;
		letter-spacing: 0.04em;
	}
	.ordering.off {
		color: var(--muted);
	}
	.mine {
		list-style: none;
		margin: 0 0 18px;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	.mine a {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		padding: 12px 16px 10px;
		border: 1px solid var(--line);
		text-decoration: none;
		color: var(--vellum);
	}
	.mine a b {
		font-weight: 400;
		color: var(--gilt);
	}
	.mine a.ready {
		border-color: var(--gilt);
		background: color-mix(in srgb, var(--gilt) 12%, transparent);
	}
	dialog fieldset.pay {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		margin: 8px 0 14px;
	}
	dialog fieldset.pay legend {
		color: #5a5f48;
		width: 100%;
	}
	dialog .pay label {
		display: inline-flex;
		flex-direction: row;
		align-items: center;
		text-transform: none;
		letter-spacing: normal;
		font-size: 17px;
		font-weight: 400;
		color: var(--ink);
		gap: 8px;
		min-height: 40px;
	}
	dialog .pay input {
		width: 20px;
		height: 20px;
		min-height: 20px;
		margin: 0;
		padding: 0;
		accent-color: var(--olive);
	}
	dialog .name-field {
		display: grid;
		text-transform: none;
		letter-spacing: normal;
		font-weight: 400;
		gap: 4px;
		margin-bottom: 14px;
		font-size: 15px;
		color: #5a5f48;
	}
	dialog .name-field input {
		font: inherit;
		font-size: 17px;
		color: var(--ink);
		background: #fffaf0;
		border: 1px solid #cdbf9f;
		padding: 10px 12px 8px;
	}
	dialog .hp {
		position: absolute;
		left: -9999px;
		width: 1px;
		height: 1px;
		overflow: hidden;
	}
	dialog .error {
		color: var(--pimento);
		font-weight: 600;
		margin-bottom: 10px;
	}

	@media (max-width: 480px) {
		h3 {
			font-size: 26px;
		}
		.top {
			gap: 10px;
		}
		.more {
			padding-left: 0;
		}
	}
</style>
