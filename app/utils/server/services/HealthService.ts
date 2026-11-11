import type { IHealthService } from "./interfaces/IHealthService";
import type { IHealthRepository } from "../repositories/interfaces/IHealthRepository";

interface HealthServiceDependencies {
  healthRepository: IHealthRepository;
}

/**
 * How long the database gets to answer before the instance reports itself
 * unhealthy. Shorter than the Dockerfile's `HEALTHCHECK --timeout`, so a
 * database that hangs rather than refuses still gets a clean 503 instead of a
 * probe that Docker has to kill.
 */
export const HEALTH_CHECK_DATABASE_TIMEOUT_MS = 3000;

class DatabaseTimeoutError extends Error {
  constructor() {
    super(`the database did not answer within ${HEALTH_CHECK_DATABASE_TIMEOUT_MS} ms`);
  }
}

export class HealthService implements IHealthService {

    private healthRepository: IHealthRepository;

    // Starts true so a database that is down from the first probe is logged too.
    private lastCheckPassed = true;

    /**
     * The one database ping this process has outstanding, if any. Every check
     * that arrives while it runs waits on it instead of starting its own, and a
     * ping that outlived its timeout stays here until the database finally
     * answers or fails it. The timeout cannot cancel the query, so without this
     * a hung database, or a burst of requests to this public, unthrottled
     * route, would pile probes onto the shared connection pool that every real
     * request needs. With it, health checks hold at most one connection.
     */
    private pingInFlight: Promise<void> | null = null;

    constructor({ healthRepository }: HealthServiceDependencies) {
        this.healthRepository = healthRepository;
    }

    async isHealthy(): Promise<boolean> {
        // Nitro does not wait for the migration plugin before it listens, so a
        // request can arrive while the schema is still being built. The
        // database answering is not enough then: every real query could fail.
        if (!this.healthRepository.haveMigrationsBeenApplied()) {
            return false;
        }

        let timer: ReturnType<typeof setTimeout> | undefined;

        try {
            await Promise.race([
                this.ping(),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => reject(new DatabaseTimeoutError()), HEALTH_CHECK_DATABASE_TIMEOUT_MS);
                }),
            ]);
        } catch (error) {
            // Logged once per outage, not on every probe; the reason stays in
            // the server log and never reaches the response.
            if (this.lastCheckPassed) {
                console.error("[health] The database check failed; reporting unhealthy until it answers again.", error);
            }
            this.lastCheckPassed = false;
            return false;
        } finally {
            clearTimeout(timer);
        }

        if (!this.lastCheckPassed) {
            console.info("[health] The database answers again.");
        }
        this.lastCheckPassed = true;
        return true;
    }

    private ping(): Promise<void> {
        this.pingInFlight ??= this.healthRepository.ping().finally(() => {
            this.pingInFlight = null;
        });
        return this.pingInFlight;
    }
}
