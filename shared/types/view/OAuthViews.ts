/** What `/oauth/authorize` shows before asking for approval. */
export type OAuthRequestView = {
	ClientName: string;
	/** Where the code goes. The name is the client's own claim; this is not. */
	Destination: { Kind: "website" | "computer" | "app"; Name: string };
	/** False when the client asked for read access only. */
	CanRequestEdit: boolean;
	/** Where Cancel leads: back to the client, with `access_denied`. */
	CancelUrl: string;
};

/** An app connected through `/oauth/authorize`, as the settings page lists it. */
export type ConnectedAppView = {
	Id: number;
	Name: string;
	Permission: "read_only" | "edit";
	/** Epoch milliseconds. */
	CreatedAt: number;
	/** Epoch milliseconds, accurate to about an hour. */
	LastUsedAt: number;
};
