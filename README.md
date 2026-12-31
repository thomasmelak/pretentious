# The Pretentious Peacock

A bar companion for a craft mixology service. The bartender records what is on the
shelf, the app suggests the cocktails that can be made from it, and each event gets
its own menu and prices. Guests see a live menu that quietly drops any drink whose
ingredients have run out. Orders are logged as cash or digital, with running totals
per event.

## What is in here

| Path | What it is |
| --- | --- |
| `src/routes/+page.svelte` | The guest menu for the live event |
| `src/routes/bar/` | Staff screens: inventory, recipes, events, orders |
| `src/lib/shared/` | Recipe library and all the rules (availability, pricing, totals). Used by both the app and the server |
| `worker/index.ts` | The API, a Cloudflare Worker storing data in a D1 database |
| `migrations/` | Database schema |
| `tests/` | Tests for the shared rules |

The app is SvelteKit, built as a static client-rendered site. The API is a single
Cloudflare Worker, which fits the free plan. Guests can read the menu without
signing in; every other request needs the bar passphrase.

## Running it

You need Node 22 or newer.

```sh
npm install
cp .dev.vars.example .dev.vars   # sets the local passphrase to "peacock"
npm run api                      # the API on http://localhost:8787, with a local database
npm run dev                      # the app on http://localhost:5173, in a second terminal
```

Open the app, follow "Behind the bar" and sign in.

Other scripts:

```sh
npm test             # rules tests
npm run check        # type check
npm run build        # static site into ./build
```

## Configuration

API:

- `BAR_PIN` is the staff passphrase, stored as a secret. Required: without it nobody
  can sign in. Locally it comes from `.dev.vars`.
- `ALLOWED_ORIGIN` is the site allowed to call the API. Defaults to any.
- `GUEST_SECRET` (optional secret) signs the table QR codes. Without it they are signed
  with a key made from `BAR_PIN`, so changing the passphrase retires every printed code.
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (optional secrets) turn on "your order is
  ready" alerts that arrive with the guest's screen off. Make a pair with
  `npm run vapid-keys`. Without them guests keep their order page open to hear about it.
- `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` (optional) turn on Cloudflare Turnstile,
  a free invisible bot check, on guest orders. Create a widget in the Cloudflare
  dashboard under Turnstile and store both keys as secrets.

App (build time):

- `VITE_API_URL` is the address of the API when the site is hosted somewhere else.
  Leave it unset when the Worker also serves the site.

## Deploying

Not wired up yet. The outline, with a free Cloudflare account:

```sh
npx wrangler login
npx wrangler d1 create pretentious-peacock   # copy the database id into wrangler.jsonc
npx wrangler secret put BAR_PIN
npm run deploy                               # builds, migrates the database, deploys
```

That hosts the API and the site together. To host the site on a static host instead,
build it with `VITE_API_URL` pointing at the Worker.

## Guests holding a place in the queue

On an event's menu page, "What guests can do with the code" chooses between ordering from
the phone (below), only looking at the menu, and holding a place in the queue. With the
queue on, a guest who scans the code, or just opens the menu from a link, can take a number,
and their page says how many are ahead and when it is their turn. Once called, and not before, they
pick their drinks on the same page and send them, then pay at the bar. The code is the same one, so
switching between the two does not void printed codes.

"Show code", at the top of every staff screen, fills a phone or tablet with the same code as
the printed one, for guests to scan at the bar, and keeps that screen awake.

One person can run the bar from the Bartender screen. Call the next number, and the guest's order
arrives on their card. Paid cash or Paid card sends it to be made, and "Handed over" finishes
their place and calls the next guest in the same tap. Not here drops an unpaid order. The
bartender can also take or change an order by hand, and "Guest without a phone" gives a number,
or takes the order straight away when nobody is waiting. An order keeps the guest's queue number. A phone holds one place at a
time, and asking again after a lost connection returns the same place. The queue is kept on
the server, so closing the browser or a dead battery does not lose a place: scanning the code
again on that phone goes back to it. If the phone stays dead, staff find the guest by number
or name, and "New phone" shows a code that moves the place to another phone. The rules are in
`src/lib/shared/places.ts`.

## Guests ordering from their phones

Choose "Order from their phones" on an event's menu page and make the
ordering code there. Leave the tables box empty for one code for the whole bar (for an
event without tables, such as a beach bar): guests collect their drinks at the bar by
order number. Or list tables for one code each, and drinks are brought to the table.
A guest scans the code, adds drinks and sends the order. They do not sign up or give any contact details. They get a private
link to their order that shows its status live and can buzz their phone when it is
ready (`src/routes/order/`, `src/service-worker.ts`).

What keeps it from being abused (`src/lib/shared/guest.ts`, `worker/index.ts`):

- An ordering code is signed by the server. It works only for its event, only while that
  event is live with guest ordering on. "Retire all printed codes" voids every code
  printed so far. Without a code the menu is browse-only.
- An order collected at the bar is held, not made: the bartender makes it only when the
  guest comes to the bar, shows their number and pays (Paid cash / Paid card). If nobody
  comes within the event's hold time (30 minutes unless changed on the event page) it
  expires as a no-show, and that phone cannot order again at that event. Staff can also
  mark a no-show by hand. A prank order costs nothing.
- Table orders wait for staff to tap Accept or Decline, unless switched off per event.
- Up to 6 drinks an order, 2 open orders per phone and 6 per table, plus rate limits
  per phone, per network and per code (a bar-wide code allows far more, since the
  whole crowd shares it). Phones and networks are counted by keyed hash
  only; no addresses are stored.
- A hidden field that only bots fill in, and Cloudflare Turnstile when it is set up.

## Event logos

An event's menu page has an "Event logo" card. The logo sits under the bar's own at the top of
the guest menu. The browser trims, shrinks and re-encodes the picture before uploading it
(`src/lib/logo.ts`), so SVGs are stored as plain pictures. A mostly dark logo gets a light backing
on a dark look, and the other way round. Pictures live in the `event_logos` table and are served
from `/api/logo/<id>`.

The Eclipse look brings the festival's logo with it, and "Elixirs by Pretentious Peacock" as a
plain line of text. An event's own logo and line replace them. The bar's logo is left out of that
look: its guidelines rule out effects, patterns and grounds other than the brand's own.

## Shots

A shot can have its own recipe: make one in the wizard, choose the Shot glass and add it to the event
like any drink. It is listed with the shots, at the size its ingredients add up to.

Any drink on an event's menu can also be sold as a shot: open the drink and tick "Also sell as a shot"
and set the size and price. The app works out the shot from the recipe, without the soda,
tonic or other mixer, so it stays available when only the mixer has run out. Guests find shots under
their own tab on the menu, staff see them in their own section, and pouring one uses a shot's worth of
stock. The guest menu shows a tab for every `category` the API sends.

## How availability works

Each recipe lists its ingredients, and some are marked optional (the olive in a
Martini, the egg white in a sour). A drink is available when every required
ingredient is in stock. When something runs out, the drink stays on the event's
menu for the bartender, marked as hidden, and disappears from the guest menu and
the order screen until the ingredient is back.
