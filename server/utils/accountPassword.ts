import { randomUUID } from "node:crypto";

let dummyHash: Promise<string> | undefined;

/**
 * Checks `password` against an account's stored hash, spending the same
 * scrypt work when there is no account or the account has no password (#286,
 * SEC-8). Answering those cases straight away told an unknown address from a
 * wrong password by response time; here they verify against a hash of a
 * random value, made once per process with the app's own parameters, and
 * then answer false.
 */
export async function verifyAccountPassword(storedHash: string | null | undefined, password: unknown): Promise<boolean> {
	const candidate = String(password);
	if (storedHash == null) {
		dummyHash ??= hashPassword(randomUUID()).catch((error: unknown) => {
			dummyHash = undefined;
			throw error;
		});
		await verifyPassword(await dummyHash, candidate);
		return false;
	}
	return await verifyPassword(storedHash, candidate);
}
