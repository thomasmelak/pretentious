type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function problem(field: Field): string {
	const v = field.validity;
	if (v.valueMissing) return 'Please fill this in.';
	if (v.rangeUnderflow) return `Use ${(field as HTMLInputElement).min} or more.`;
	if (v.rangeOverflow) return `Use ${(field as HTMLInputElement).max} or less.`;
	return 'Please check this.';
}

/**
 * Say what is wrong with a field under the field itself, in the app's own type, instead of
 * in the browser's bubble. Returns a function that stops doing so.
 */
export function ownFieldMessages(): () => void {
	let first = true;
	const onInvalid = (e: Event) => {
		e.preventDefault();
		// Only the first field that needs attention, as the browser would.
		if (!first) return;
		first = false;
		setTimeout(() => (first = true));
		const field = e.target as Field;
		field.parentElement?.querySelector(':scope > .field-problem')?.remove();
		const note = document.createElement('small');
		note.className = 'field-problem';
		note.setAttribute('role', 'alert');
		note.textContent = problem(field);
		field.insertAdjacentElement('afterend', note);
		field.focus();
		const clear = () => {
			note.remove();
			field.removeEventListener('input', clear);
			clearTimeout(timer);
		};
		field.addEventListener('input', clear);
		const timer = setTimeout(clear, 6000);
	};
	document.addEventListener('invalid', onInvalid, true);
	return () => document.removeEventListener('invalid', onInvalid, true);
}
