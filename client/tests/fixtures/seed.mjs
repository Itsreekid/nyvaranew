// TEST-ONLY fixture data for the isolated local database. These credentials exist
// only in the throwaway embedded PostgreSQL started by tests/integration/run.mjs.
import bcrypt from 'bcryptjs';

export const IDS = {
  category: '11111111-1111-4111-8111-111111111111',
  p1: '22222222-2222-4222-8222-222222222221',      // colors, discount, quantity break, cost_price marker
  p2: '22222222-2222-4222-8222-222222222222',      // stock 1, no colors (concurrency)
  p3: '22222222-2222-4222-8222-222222222223',      // inactive
  p4: '22222222-2222-4222-8222-222222222224',      // stock 0
  order: '33333333-3333-4333-8333-333333333331',
};

export const USERS = {
  admin:    { username: 'admin.test',    pass: 'Local-test-admin-01', role: 'admin',    fullName: 'Admin Test' },
  admin2:   { username: 'admin2.test',   pass: 'Local-test-admin-02', role: 'admin',    fullName: 'Second Admin' },
  employee: { username: 'employee.test', pass: 'Local-test-staff-01', role: 'employee', fullName: 'Employee Test' },
  throttle: { username: 'throttle.test', pass: 'Local-test-thrtl-01', role: 'employee', fullName: 'Throttle Test' },
};

/** Distinctive cost price, so leaks are detectable in any response body. */
export const COST_MARKER = '7777.777';

export const P1_COLORS = [
  { id: 'black', name: 'Noir Classique', hex1: '#000', image_url: 'https://assets.nyvara.com/black.webp' },
  { id: 'transparent', name: 'Transparent', hex1: '#ccc', image_url: 'https://assets.nyvara.com/t.webp', isAvailable: false },
];

export async function seed(sql) {
  await sql`INSERT INTO categories (id, name) VALUES (${IDS.category}, 'Lunettes de soleil')`;
  await sql`
    INSERT INTO products (id, title, description, price, final_price, cost_price, stock, discount,
      image_url, category_id, gender, color_options, quantity_breaks, is_active, rating, review_count)
    VALUES
      (${IDS.p1}, 'Aviator Test', 'Desc', 120, 99, ${COST_MARKER}, 5, 18, 'https://assets.nyvara.com/p1.webp',
       ${IDS.category}, 'unisex', ${sql.json(P1_COLORS)}, ${sql.json([{ min_qty: 2, total_price: 200 }])}, true, 4.8, 120),
      (${IDS.p2}, 'Single Stock', 'Desc', 50, NULL, ${COST_MARKER}, 1, NULL, 'https://assets.nyvara.com/p2.webp',
       ${IDS.category}, 'homme', NULL, NULL, true, NULL, NULL),
      (${IDS.p3}, 'Inactive', 'Desc', 60, NULL, ${COST_MARKER}, 10, NULL, NULL, ${IDS.category}, 'femme', NULL, NULL, false, NULL, NULL),
      (${IDS.p4}, 'Sold Out', 'Desc', 70, NULL, ${COST_MARKER}, 0, NULL, NULL, ${IDS.category}, 'femme', NULL, NULL, true, NULL, NULL)`;
  await sql`
    INSERT INTO orders (id, customer_name, phone, city, address, country, total_price, call_status)
    VALUES (${IDS.order}, 'Existing Customer', '98765432', 'Sousse', 'Private address 42', 'Tunisie', 120, 'pending')`;
  for (const user of Object.values(USERS)) {
    await sql`INSERT INTO admin_users (username, password_hash, role, full_name)
              VALUES (${user.username}, ${await bcrypt.hash(user.pass, 4)}, ${user.role}, ${user.fullName})`;
  }
}
