export interface IHealthService {
  /**
   * Whether this instance can serve requests: the migrations it ran on boot
   * have finished, and the database answers a trivial query within
   * `HEALTH_CHECK_DATABASE_TIMEOUT_MS`. Never throws.
   */
  isHealthy(): Promise<boolean>;
}
