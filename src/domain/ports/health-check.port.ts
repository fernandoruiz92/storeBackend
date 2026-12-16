export const HEALTH_CHECK_PORT = Symbol('HEALTH_CHECK_PORT');

export interface HealthCheckPort {
  checkDatabase(): Promise<boolean>;
}
