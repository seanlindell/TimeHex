/** What `GET /api/version` answers; `shared/api/changelog.ts` says how clients use it. */
export type ApiVersionView = {
	/** The API version this server speaks. */
	ApiVersion: number;
	/** The oldest API version a client may have been built for and still work here. */
	MinimumClientApiVersion: number;
};
