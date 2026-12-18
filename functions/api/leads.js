// Protected lead list for the interim alert + Google Drive copy sync.
// Patched 18 Dec 2026 (prepared, not yet deployed): returns consent fields too.
export async function onRequestGet(context) {
  const {request, env} = context;
  const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json','cache-control':'no-store'}});
  if (!env.DB || !env.ADMIN_KEY) return json({ok:false,error:'not configured'},503);
  if (request.headers.get('x-admin-key') !== env.ADMIN_KEY) return json({ok:false,error:'unauthorized'},401);
  for (const col of ['consent TEXT', 'consent_at TEXT']) {
    try { await env.DB.prepare(`ALTER TABLE leads ADD COLUMN ${col}`).run(); } catch {}
  }
  const url=new URL(request.url);
  const after=Math.max(0, Number(url.searchParams.get('after')||0) || 0);
  const rows=await env.DB.prepare('SELECT id,urn,month_tag,lead_date,name,mobile,city,state,status,education_year,age,height,weight,program,source,medium,campaign,stage,created_at,consent,consent_at FROM leads WHERE id>? ORDER BY id ASC LIMIT 100').bind(after).all();
  return json({ok:true, leads:rows.results||[]});
}
