declare module "#auth-utils" {
	interface User {
		id: number;
		username: string;
		email: string;
		emailVerified: boolean;
		googleId?: string;
	}
}
export {};
