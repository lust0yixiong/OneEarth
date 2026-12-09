const testDatabase = /(?:^|[-_])test(?:[-_]|$)/u;
const legacyDatabase = /^(?:native_agui_[a-z0-9_]+|oneearth_executor_admission_[a-f0-9]+)$/u;

export function assertPgTestDsn(value, label = "PostgreSQL fixture DSN") {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Error(`${label} must be a PostgreSQL DSN for a local test database.`);
  }
  const database = url.pathname.slice(1);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.search || url.hash || !/^[a-z][a-z0-9_-]{0,62}$/u.test(database) ||
      (!testDatabase.test(database) && !legacyDatabase.test(database))) {
    throw Error(`${label} must name a local PostgreSQL test database without connection overrides.`);
  }
}

export function validatePgTestDsnEnvironment(environment) {
  for (const [name, value] of Object.entries(environment)) {
    if (/^ONEEARTH_[A-Z0-9_]+_TEST_DATABASE_URL$/u.test(name) && value !== undefined) {
      assertPgTestDsn(value, name);
    }
  }
}
