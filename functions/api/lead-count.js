// Public lead counter for card-free new-lead detection.
// Returns only the latest lead id and total count, never personal data.
export async function onRequestGet(context) {
  const { env } = context;
  const json = (o, s = 200) => new Response(JSON.stringify(o), {
    status: s,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
  if (!env.DB) return json({ ok: false, error: 'not configured' }, 503);
  const row = await env.DB.prepare(
    'SELECT COALESCE(MAX(id), 0) AS latest_id, COUNT(*) AS total FROM leads'
  ).first();
  return json({ ok: true, latest_id: row.latest_id, total: row.total });
}
