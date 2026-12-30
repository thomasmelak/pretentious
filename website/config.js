// Site settings. Edit these values; nothing else needs to change.
window.PEACOCK = {
	// Address of the live guest menu (the menu app), for example
	// "https://menu.example.com/". While empty, "Tonight's menu" links are hidden
	// and visitors are pointed at the sample menu on this page instead.
	menuUrl: 'https://pretentious-peacock.peacock-menu.workers.dev/#/',

	// Where event enquiries should go. While empty, the enquiry form still drafts
	// the email, and the visitor's mail app opens with no recipient filled in.
	enquiryEmail: '',

	// A big "See tonight's menu" button at the top of the homepage, for a live
	// event. It shows until the "until" time, then hides itself. To switch it off
	// early, set liveEvent to null. Times are Addis Ababa time (+03:00).
	liveEvent: {
		label: 'Pouring now at Lake Langano',
		until: '2027-01-04T06:00:00+03:00'
	}
};
