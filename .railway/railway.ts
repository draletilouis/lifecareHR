import { defineRailway, github, postgres, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const Postgres = postgres("Postgres", { region: "us-west2" });
  Postgres.networking = { privateNetworkEndpoint: "postgres" };
  const postgresVolume = volume("postgres-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-west2", sizeMB: 50000 });
  const lifecarehrVolume = volume("lifecarehr-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-west2", sizeMB: 50000 });
  const illustriousAdaptation = service("illustrious-adaptation", {
    source: github("draletilouis/lifecareHR", { checkSuites: false }),
    build: "npm run build",
    start: "npm run start",
    healthcheck: "/api/ready",
    healthcheckTimeout: 120,
    preDeploy: "npm run db:migrate",
    replicas: { "us-west2": 1 },
    domains: ["demo.lifecarehospital.co.ug", "saas.lefori.com"],
    volumeMounts: { "/data": lifecarehrVolume },
    env: { DATABASE_URL: preserve(), SEED_ADMIN_EMAIL: preserve(), STORAGE_DIR: preserve() },
  });

  return project("disciplined-exploration", {
    resources: [illustriousAdaptation, Postgres, postgresVolume, lifecarehrVolume],
  });
});
