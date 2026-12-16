export type ComponentStatus = 'up' | 'down';

export type HealthStatus = {
  status: ComponentStatus;
  database: ComponentStatus;
  checkedAt: string;
};
