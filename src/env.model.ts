export interface Env {
  PORT: number;

  // NATS (cliente hacia notification-ms, eventos fire-and-forget)
  NATS_SERVERS: string;

  // gRPC (servidor, entrada síncrona desde api-gateway)
  AUTH_GRPC_URL: string;

  // Database
  POSTGRES_HOST: string;
  POSTGRES_PORT: number;
  POSTGRES_DB: string;
  POSTGRES_USER: string;
  POSTGRES_PASSWORD: string;

  // Auth
  JWT_SECRET: string;

  // Seed
  SUPERADMIN_EMAIL: string;
  SUPERADMIN_PASSWORD: string;
}
