import { sql } from '@/lib/db';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { AI_ORDER_NOTE_PREFIX } from '@/lib/orders/ai-marker';

import { validInputs } from '@/lib/monthly-report';

const monthPattern = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  const month = new URL(request.url).searchParams.get('month')
    ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date()).slice(0, 7);
  if (!monthPattern.test(month)) {
    return privateJson({ error: 'Mois invalide' }, { status: 400 });
  }

  try {
    const [result] = await sql`
      WITH bounds AS (
        SELECT ${month + '-01'}::date AS start_day
      ), normalized AS NOT MATERIALIZED (
        SELECT orders.*,
          replace(lower(trim(cosmos_status)), '_', '-') AS courier,
          lower(trim(call_status)) AS decision,
          lower(trim(to_jsonb(orders)->>'status')) AS legacy, -- optional column: absent from some databases
          nullif(trim(cosmos_barcode),'') IS NOT NULL AS tracked
        FROM orders
      ), classified AS NOT MATERIALIZED (
        SELECT o.id, o.customer_name, o.created_at, o.tracked,
          (o.created_at AT TIME ZONE 'Africa/Tunis')::date AS day,
          o.total_price::numeric AS amount, coalesce(nullif(trim(o.city), ''), 'Non précisée') AS city,
          nullif(right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 8), '') AS buyer,
          coalesce(starts_with(o.private_note, ${AI_ORDER_NOTE_PREFIX}), false) AS ai,
          CASE
            WHEN o.courier IN ('delivered','livré','livrée','livre','livree') THEN 'Livrée'
            WHEN o.courier IN ('return-stock','received-return','return-in-transfer',
              'final-return','returned','retourné','retournée','retour','rejected','refused') THEN 'Retour'
            WHEN o.decision IN ('delivered','livré','livrée') THEN 'Livrée'
            WHEN o.decision IN ('returned','retourné','retournée','retour') THEN 'Retour'
            WHEN o.courier = 'to-be-verified' THEN 'À vérifier'
            WHEN o.courier IN ('in-delivery','in-depot','in-transfer','to-be-picked','shipped') THEN 'En acheminement'
            WHEN o.decision = 'rejected' THEN 'Refus avant envoi'
            WHEN o.legacy IN ('delivered','livré','livrée') THEN 'Livrée'
            WHEN o.legacy IN ('returned','retourné','retournée') THEN 'Retour'
            WHEN o.decision IN ('confirmed','packed') OR o.tracked THEN 'En préparation'
            ELSE 'En attente' END AS state
        FROM normalized o
      ), monthly AS (
        SELECT o.* FROM classified o CROSS JOIN bounds
        WHERE o.created_at >= (start_day::timestamp AT TIME ZONE 'Africa/Tunis')
          AND o.created_at < ((start_day + interval '1 month') AT TIME ZONE 'Africa/Tunis')
      ), pipeline AS (
        SELECT *, state IN ('En préparation','En acheminement','À vérifier') AS open_order
        FROM monthly
      ), lines AS (
        SELECT m.id, m.state, i.product_id, p.title, i.quantity AS qty,
          i.quantity * p.cost_price::numeric AS cost,
          i.quantity * p.price::numeric AS catalog,
          i.quantity * i.quantity_break_price::numeric AS sold,
          coalesce(i.quantity,0) <= 0 OR coalesce(p.cost_price,0) <= 0 AS missing,
          p.id IS NULL OR coalesce(i.quantity,0) <= 0 AS bad_line
        FROM monthly m JOIN order_items i ON i.order_id = m.id
        LEFT JOIN products p ON p.id = i.product_id
        WHERE m.state NOT IN ('En attente','Refus avant envoi')
      ), totals AS (
        SELECT m.*, l.cost, l.catalog, l.missing, l.no_price, l.bad_line
        FROM pipeline m LEFT JOIN (
          SELECT id, sum(cost) cost, sum(catalog) catalog, bool_or(missing) missing, bool_or(bad_line) bad_line,
            bool_or(catalog IS NULL OR qty <= 0) no_price
          FROM lines GROUP BY id
        ) l USING (id)
      ), customers AS (
        SELECT buyer, count(*) purchases FROM monthly
        WHERE state = 'Livrée' AND length(buyer) = 8 GROUP BY buyer
      ), previous AS (
        SELECT DISTINCT buyer FROM classified CROSS JOIN bounds
        WHERE created_at < (start_day::timestamp AT TIME ZONE 'Africa/Tunis') AND state = 'Livrée'
      ), weeks AS (
        SELECT greatest(d::date,start_day) AS first_day,
          least(d::date + 6, (start_day + interval '1 month')::date - 1) AS last_day
        FROM bounds CROSS JOIN LATERAL generate_series(date_trunc('week',start_day::timestamp),
          start_day + interval '1 month - 1 day', interval '1 week') d
      )
      SELECT count(*)::int AS orders, (SELECT count(*)::int FROM orders) AS lifetime,
        count(*) FILTER (WHERE open_order)::int AS open_count,
        count(*) FILTER (WHERE open_order AND NOT tracked)::int AS no_tracking,
        count(*) FILTER (WHERE tracked AND state NOT IN ('Livrée','Retour'))::int AS awaiting_sync,
        CASE WHEN count(*) FILTER (WHERE open_order AND amount IS NULL) = 0
          THEN coalesce(sum(amount) FILTER (WHERE open_order),0)::float8 END AS open_value,
        CASE WHEN count(*) FILTER (WHERE open_order AND missing IS NOT FALSE) = 0
          THEN coalesce(sum(cost) FILTER (WHERE open_order),0)::float8 END AS open_cost,
        count(*) FILTER (WHERE state='Livrée')::int AS delivered,
        count(*) FILTER (WHERE state='Retour')::int AS returned,
        count(*) FILTER (WHERE state='Livrée' AND missing IS NOT FALSE)::int AS incomplete,
        count(*) FILTER (WHERE state='Livrée' AND amount IS NULL)::int AS unpriced,
        (SELECT json_agg(b) FROM (SELECT l.product_id, coalesce(p.title,'Produit sans nom') AS title,
            count(DISTINCT l.id)::int AS orders
          FROM lines l JOIN products p ON p.id = l.product_id
          WHERE l.state='Livrée' AND coalesce(p.cost_price,0) <= 0
          GROUP BY l.product_id,p.title ORDER BY orders DESC,title) b) AS blocking_products,
        (SELECT json_agg(b) FROM (SELECT id,customer_name,day,
            concat_ws(' · ', CASE WHEN missing IS NULL THEN 'Aucun article enregistré'
              WHEN bad_line THEN 'Produit supprimé ou quantité manquante' END,
              CASE WHEN amount IS NULL THEN 'Total manquant' END) AS reason
          FROM totals WHERE state='Livrée' AND (missing IS NULL OR bad_line OR amount IS NULL)
          ORDER BY day DESC,id) b) AS blocking_orders,
        coalesce(sum(amount) FILTER (WHERE state='Livrée'),0)::float8 AS sales,
        coalesce(sum(amount) FILTER (WHERE state='Retour'),0)::float8 AS lost,
        coalesce(sum(cost) FILTER (WHERE state='Livrée'),0)::float8 AS costs,
        CASE WHEN count(*) FILTER (WHERE state='Livrée' AND no_price IS NOT FALSE)=0
          THEN coalesce(sum(catalog) FILTER (WHERE state='Livrée'),0)::float8 END AS catalog,
        coalesce(sum(amount) FILTER (WHERE ai AND state='Livrée'),0)::float8 AS assistant,
        (SELECT count(*)::int FROM orders WHERE created_at >=
          (date_trunc('day', now() AT TIME ZONE 'Africa/Tunis') AT TIME ZONE 'Africa/Tunis')
          AND created_at <= now()) AS today,
        (SELECT count(*) FROM customers)::int AS buyers,
        (SELECT count(*) FROM customers JOIN previous USING(buyer))::int AS returning,
        (SELECT count(*) FROM customers LEFT JOIN previous USING(buyer)
          WHERE purchases > 1 OR previous.buyer IS NOT NULL)::int AS repeat,
        (SELECT json_agg(w ORDER BY first_day) FROM (
          SELECT first_day,last_day,count(id) AS orders,
            count(*) FILTER (WHERE state='Retour') AS returned,
            count(*) FILTER (WHERE state='Livrée') AS delivered,
            coalesce(sum(amount) FILTER (WHERE state='Retour'),0) AS lost,
            coalesce(sum(amount) FILTER (WHERE state='Livrée'),0) AS sales
          FROM weeks LEFT JOIN monthly ON day BETWEEN first_day AND last_day GROUP BY first_day,last_day
        ) w) AS weeks,
        (SELECT json_object_agg(state,n) FROM (SELECT state,count(*) n FROM monthly GROUP BY state) s) AS states,
        (SELECT json_agg(c) FROM (SELECT city,count(*) n, count(*) FILTER (WHERE state='Retour') AS returns
          FROM monthly GROUP BY city ORDER BY n DESC,city LIMIT 5) c) AS cities,
        (SELECT json_agg(p) FROM (
          SELECT product_id,coalesce(title,'Produit supprimé') AS title,
            coalesce(sum(qty) FILTER (WHERE state='Livrée'),0) AS units,
            coalesce(sum(qty) FILTER (WHERE state='Retour'),0) AS returns,
            CASE WHEN NOT bool_or(missing OR sold IS NULL) FILTER (WHERE state='Livrée')
              THEN sum(sold-cost) FILTER (WHERE state='Livrée') END AS margin
          FROM lines WHERE state IN ('Livrée','Retour') GROUP BY product_id,title ORDER BY units DESC,returns DESC,title LIMIT 8
        ) p) AS products,
        (SELECT json_agg(p) FROM (SELECT title,stock FROM products WHERE is_active IS NOT FALSE
          AND allow_unlimited_stock IS NOT TRUE AND stock <= 5 ORDER BY stock,title LIMIT 6) p) AS stock,
        (SELECT json_agg(r) FROM (SELECT id,customer_name,day,state,amount FROM monthly
          ORDER BY created_at DESC,id LIMIT 5) r) AS recent
      FROM totals
    `;
    // Saved inputs are secondary: without migration 023 the figures must still load.
    const [report = null] = await sql`
      SELECT inputs, revision FROM nyvara_monthly_reports WHERE month_start = ${month + '-01'}::date
    `.catch((err) => {
      if (err?.code !== '42P01') throw err;
      console.error('[GET /api/orders/stats] nyvara_monthly_reports is missing: run npm run migrate:checkout');
      return [];
    });
    return privateJson({ data: { ...result, report, month } });
  } catch (err) {
    return serverError('GET /api/orders/stats', err);
  }
}

export async function PUT(request: Request) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null);
  const { month, inputs, revision } = body ?? {};
  if (typeof month !== 'string' || !monthPattern.test(month) || !validInputs(inputs)
    || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483646) {
    return privateJson({ error: 'Vérifiez les montants et les campagnes du mois.' }, { status: 400 });
  }
  try {
    const date = month + '-01';
    const [saved] = revision === 0
      ? await sql`INSERT INTO nyvara_monthly_reports (month_start, inputs)
          VALUES (${date}::date, ${sql.json(inputs)})
          ON CONFLICT (month_start) DO NOTHING RETURNING revision`
      : await sql`UPDATE nyvara_monthly_reports
          SET inputs = ${sql.json(inputs)}, revision = revision + 1, updated_at = now()
          WHERE month_start = ${date}::date AND revision = ${revision} RETURNING revision`;
    if (!saved) {
      return privateJson({ error: 'Ce mois a été modifié ailleurs. Actualisez avant de reprendre vos modifications.' }, { status: 409 });
    }
    return privateJson({ revision: saved.revision });
  } catch (err) {
    return serverError('PUT /api/orders/stats', err);
  }
}
