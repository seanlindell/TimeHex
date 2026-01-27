export interface createUserType {
	username: string;
	email: string;
	password: string | undefined;
	timezone: string;
    googleId: string | undefined;
    emailVerified: boolean;
}