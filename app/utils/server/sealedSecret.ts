import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encryption for the few secrets the app has to read back, as opposed to the
 * passwords, API keys and one-time tokens it only ever compares and therefore
 * stores as hashes. The key is derived from `NUXT_SESSION_PASSWORD`, so a copy
 * of the database alone gives nothing away, and there is no second secret for
 * a self-hoster to manage. Changing that password makes what was sealed before
 * unreadable, so only seal what the app can do without.
 */

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** `purpose` separates the keys, so one kind of secret never opens as another. */
function deriveKey(purpose: string): Buffer | null {
    const secret = process.env.NUXT_SESSION_PASSWORD;
    if (secret === undefined || secret.length === 0) return null;
    return Buffer.from(hkdfSync("sha256", secret, "", `timehex:${purpose}`, 32));
}

/** Null when there is no session password to derive the key from. */
export function sealSecret(plaintext: string, purpose: string): string | null {
    const key = deriveKey(purpose);
    if (key === null) return null;

    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const sealed = Buffer.concat([iv, cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
    return `${VERSION}.${sealed.toString("base64url")}`;
}

/** Null when it was sealed with another key or purpose, or has been altered. */
export function openSecret(sealed: string, purpose: string): string | null {
    const key = deriveKey(purpose);
    const [version, encoded] = sealed.split(".");
    if (key === null || version !== VERSION || encoded === undefined) return null;

    const bytes = Buffer.from(encoded, "base64url");
    if (bytes.length < IV_BYTES + TAG_BYTES) return null;

    try {
        const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
        decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
        return Buffer.concat([
            decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES)),
            decipher.final(),
        ]).toString("utf8");
    } catch {
        return null;
    }
}
