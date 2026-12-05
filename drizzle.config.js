import "dotenv/config";

// Reads DATABASE_URL from the environment/.env so `npm run db:push` works on any host.
const config = {
  dialect: "postgresql",
  schema: "./src/db/schema.js",
  dbCredentials: { url: process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/app_db" },
};
export default config;
