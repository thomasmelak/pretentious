/**
 * Web Push without a library: the alert carries no message, so nothing needs encrypting.
 * The guest's phone wakes its service worker, which asks the API what changed and shows
 * the alert itself. Only the VAPID signature (RFC 8292) is needed here.
 */
import { b64url, fromB64url } from '../src/lib/shared/guest.ts';

/** Push services browsers use. Anything else is refused, so the Worker cannot be aimed elsewhere. */
const PUSH_HOSTS = [
	/^fcm\.googleapis\.com$/,
	/^updates\.push\.services\.mozilla\.com$/,
	/^([a-z0-9-]+\.)*notify\.windows\.com$/,
	/^web\.push\.apple\.com$/,
	/^([a-z0-9-]+\.)*push\.apple\.com$/
];

export function pushEndpointAllowed(endpoint: unknown): endpoint is string {
	if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
	try {
		const url = new URL(endpoint);
		return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
	} catch {
		return false;
	}
}

export interface VapidKeys {
	/** Uncompressed P-256 public key, base64url: what the browser subscribes with. */
	publicKey: string;
	/** The private scalar `d`, base64url. */
	privateKey: string;
}

const encode = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));

async function signingKey(keys: VapidKeys): Promise<CryptoKey> {
	const pub = fromB64url(keys.publicKey);
	if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC_KEY is not a P-256 public key.');
	return crypto.subtle.importKey(
		'jwk',
		{
			kty: 'EC',
			crv: 'P-256',
			x: b64url(pub.slice(1, 33)),
			y: b64url(pub.slice(33)),
			d: keys.privateKey,
			ext: true
		},
		{ name: 'ECDSA', namedCurve: 'P-256' },
		false,
		['sign']
	);
}

/** The Authorization header for one push service. `subject` is the app's https address. */
export async function vapidHeader(keys: VapidKeys, endpoint: string, subject: string): Promise<string> {
	const aud = new URL(endpoint).origin;
	const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
	const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({ aud, exp, sub: subject })}`;
	const sig = await crypto.subtle.sign(
		{ name: 'ECDSA', hash: 'SHA-256' },
		await signingKey(keys),
		new TextEncoder().encode(unsigned)
	);
	return `vapid t=${unsigned}.${b64url(new Uint8Array(sig))}, k=${keys.publicKey}`;
}

/** Wake one phone. Returns false when the subscription is gone and should be forgotten. */
export async function sendPush(keys: VapidKeys, endpoint: string, subject: string): Promise<boolean> {
	const res = await fetch(endpoint, {
		method: 'POST',
		headers: {
			authorization: await vapidHeader(keys, endpoint, subject),
			ttl: '3600',
			urgency: 'high',
			'content-length': '0'
		}
	});
	if (res.status === 404 || res.status === 410) return false;
	if (!res.ok) console.warn('Push refused', res.status, await res.text().catch(() => ''));
	return true;
}
