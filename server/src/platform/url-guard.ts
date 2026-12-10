/**
 * Pure address rules for the SSRF fence in safe-fetch.ts: which hosts count as
 * this machine and which resolved addresses are public (private, link-local /
 * cloud metadata, CGNAT, reserved ranges refused in every IPv6 spelling).
 *
 * The implementation lives in the pure domain file skills/url.domain.ts: the
 * onion check forbids a domain file importing from platform/, while
 * skills-injection.test.ts imports these helpers from url.domain.js.
 */
export { isLoopbackHost, isLoopbackIp, isPublicOrLoopbackIp } from '../modules/skills/url.domain.js';
