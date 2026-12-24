import type { ClientAuthorizationView } from "~~/shared/types/view/ClientAuthorizationView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

/** How long an approved code can be exchanged for a key. */
export const CLIENT_AUTHORIZATION_CODE_LIFETIME_MS = 5 * 60 * 1000;

export type ClientAuthorizeResult =
    | { Success: true; Message: string; Authorization: ClientAuthorizationView }
    | { Success: false; Message: string; Authorization: null };

export type ClientTokenResult =
    | { Success: true; Message: string; Key: NewApiKeyView }
    | { Success: false; Message: string; Key: null };

/**
 * Connecting a client (the browser extension) to an account without it ever
 * seeing a password: authorization code + PKCE (RFC 7636, S256 only).
 *
 * 1. The client makes a random `code_verifier`, and opens
 *    `/connect?challenge=<S256(verifier)>&…` on the server in a browser tab.
 * 2. The person, signed in there by whatever method they use (password,
 *    Google, Apple), approves; `authorizeClient` stores a one-time code bound
 *    to the challenge, and the page puts the code in the tab's address.
 * 3. The client reads the code and calls `exchangeCode` with the verifier,
 *    which only it ever held, and receives a device API key named after it.
 *
 * Someone who tricks a person into approving a challenge of theirs gets
 * nothing: the code lands in the victim's tab, and without the verifier it
 * cannot be exchanged anyway.
 */
export interface IClientAuthorizationService {
    /**
     * @param sessionVersion the approving session's version (#287), carried by
     *   the code so a password reset before the exchange voids it.
     */
    authorizeClient(userId: number, sessionVersion: number, codeChallenge: unknown, clientName: unknown): Promise<ClientAuthorizeResult>;

    exchangeCode(code: unknown, codeVerifier: unknown): Promise<ClientTokenResult>;
}
