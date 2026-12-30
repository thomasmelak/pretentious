import type { IconName } from '#lib/components/Icon.svelte';

/** A question before something that is hard to take back. */
export interface Question {
	title: string;
	/** What happens if they go ahead, in a sentence. */
	text?: string;
	/** The button that goes ahead, named after what it does: "Leave the queue". */
	yes: string;
	/** The button that changes nothing, and the easy one to hit: "Keep my place". */
	no: string;
	/** What it is about: a guest's number, or an icon. The bar's own mark if neither. */
	number?: number;
	icon?: IconName;
}

/** The app's own confirm box, shown by Ask.svelte. The browser's is never used. */
class Ask {
	question = $state<Question | null>(null);
	#answer: ((yes: boolean) => void) | undefined;

	/** True only if they chose to go ahead. Closing it any other way means no. */
	ask(question: Question): Promise<boolean> {
		this.answer(false);
		this.question = question;
		return new Promise((resolve) => (this.#answer = resolve));
	}

	answer(yes: boolean) {
		this.question = null;
		this.#answer?.(yes);
		this.#answer = undefined;
	}
}

export const asking = new Ask();
export const ask = (question: Question) => asking.ask(question);
