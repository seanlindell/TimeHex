declare module "#auth-utils" {
	interface User {
		id: number;
		username: string;
		email: string;
		emailVerified: boolean;
		googleId?: string;
	}

	interface UserSession {
		/**
		 * The account's `session_version` when this session signed in (#287).
		 * Written by the sign-in handlers, and by a password change for the
		 * session that made it; `assertAccountActive` ends any other.
		 */
		sessionVersion?: number;
	}
}
export {};
