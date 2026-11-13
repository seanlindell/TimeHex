export interface IHealthRepository {

    /** Runs a trivial query; resolves when the database answered, rejects when it did not. */
    ping(): Promise<void>;
}
