export interface IHealthRepository {

    /** Runs a trivial query; resolves when the database answered, rejects when it did not. */
    ping(): Promise<void>;

    /** Whether this process has finished applying the migration chain (`server/plugins/00.migrate.ts`). */
    haveMigrationsBeenApplied(): boolean;
}
