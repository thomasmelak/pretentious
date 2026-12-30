import eclipseLogo from './assets/eclipse-logo.webp';
import eclipseMark from './assets/eclipse-mark.svg';
import head from './assets/head.svg';
import roseMark from './assets/rose-mark.svg';
import type { ThemeId } from './shared/types.ts';

export interface Theme {
	id: ThemeId;
	/** Whose brand it is. Light and dark looks of one brand share its mark, icons and words. */
	brand: 'peacock' | 'rosebar';
	/** Shown in the settings switch. */
	label: string;
	/** The bar's name, for page titles and screen readers. */
	name: string;
	/** Square mark for the bar header and sign-in screen. */
	mark: string;
	/** Whether the page behind everything is dark or light. */
	ground: 'dark' | 'light';
	/** Browser chrome colour on phones. */
	chrome: string;
	/**
	 * For a partner's event: their logo, until the event is given its own, and a line of text
	 * saying who pours. The bar's logo is left out, as its guidelines rule out grounds like these.
	 */
	event?: { logo: { src: string; w: number; h: number }; byline: string };
	/** Extra web fonts the look needs, or none. */
	fonts?: string;
}

export const THEMES: Record<ThemeId, Theme> = {
	peacock: {
		id: 'peacock',
		brand: 'peacock',
		label: 'The Pretentious Peacock',
		name: 'The Pretentious Peacock',
		mark: head,
		ground: 'dark',
		chrome: '#2C331C'
	},
	eclipse: {
		id: 'eclipse',
		brand: 'peacock',
		label: 'Eclipse',
		name: 'The Pretentious Peacock',
		mark: eclipseMark,
		ground: 'dark',
		chrome: '#070503',
		event: { logo: { src: eclipseLogo, w: 720, h: 266 }, byline: 'Elixirs by Pretentious Peacock' },
		fonts:
			'https://fonts.googleapis.com/css2?family=Anton&family=Familjen+Grotesk:ital,wght@0,400..700;1,400..700&display=swap'
	},
	rosebar: {
		id: 'rosebar',
		brand: 'rosebar',
		label: 'Rosebar, dark',
		name: 'Rosebar',
		mark: roseMark,
		ground: 'dark',
		chrome: '#111010',
		fonts:
			'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;1,400&family=Source+Sans+3:wght@400;600&display=swap'
	},
	'rosebar-light': {
		id: 'rosebar-light',
		brand: 'rosebar',
		label: 'Rosebar, light',
		name: 'Rosebar',
		mark: roseMark,
		ground: 'light',
		chrome: '#FAF7F5',
		fonts:
			'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;1,400&family=Source+Sans+3:wght@400;600&display=swap'
	}
};

const KEY = 'pp-theme';

const isTheme = (id: unknown): id is ThemeId => typeof id === 'string' && id in THEMES;

function saved(): ThemeId {
	try {
		const id = localStorage.getItem(KEY);
		if (isTheme(id)) return id;
	} catch {
		// Storage is off. Use the house look.
	}
	return 'peacock';
}

/**
 * The look on screen. The bar sets it for everyone in Settings; each screen passes on what
 * the server says. This device remembers the last one so a reload does not flash the other look.
 */
class ThemeState {
	id = $state<ThemeId>(typeof window === 'undefined' ? 'peacock' : saved());
	current = $derived(THEMES[this.id]);

	constructor() {
		if (typeof window !== 'undefined') paint(THEMES[this.id]);
	}

	/** Wear the look the server sent. Missing means the house look. */
	use(id: ThemeId | undefined) {
		const next = isTheme(id) ? id : 'peacock';
		if (next === this.id) return;
		this.id = next;
		try {
			localStorage.setItem(KEY, next);
		} catch {
			// Private windows can refuse. It still applies for this visit.
		}
		paint(THEMES[next]);
	}
}

function paint(theme: Theme) {
	const root = document.documentElement;
	if (theme.id === 'peacock') delete root.dataset.theme;
	else root.dataset.theme = theme.id;
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.chrome);
	// Tab icon, home-screen icon and app manifest. The house look's are the ones in the page;
	// any other brand or partner keeps its own copies in a folder named after it.
	const folder = theme.event ? theme.id : theme.brand;
	for (const link of document.querySelectorAll<HTMLLinkElement>('link[data-icon]')) {
		link.dataset.house ??= link.getAttribute('href') ?? '';
		const own = link.dataset.house.replace(/[^/]*$/, `${folder}/${link.dataset.icon}`);
		link.setAttribute('href', folder === 'peacock' ? link.dataset.house : own);
	}
	if (theme.fonts && !document.querySelector(`link[href="${theme.fonts}"]`)) {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = theme.fonts;
		document.head.append(link);
	}
}

export const theme = new ThemeState();
