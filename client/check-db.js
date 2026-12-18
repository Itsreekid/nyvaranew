// Read-only diagnostic: lists the columns of the products table.
// The connection string comes ONLY from the environment. Never hard-code credentials.
//   DATABASE_URL=... node check-db.js
const postgres = require('postgres');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

sql`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'products' ORDER BY ordinal_position`
  .then(res => {
    console.table(res.map(({ column_name, data_type }) => ({ column_name, data_type })));
    return sql.end();
  })
  .catch(err => {
    console.error(err.message);
    process.exit(1);
  });
