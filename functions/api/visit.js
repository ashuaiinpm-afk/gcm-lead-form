// Visitor counter, Ashu order 22 Dec 2026: page visitors count pata hona chahiye.
// POST {page, source} records one visit and returns total for that page.
// GET with x-admin-key returns counts per page and per source.
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,x-admin-key'};
const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json','cache-control':'no-store',...cors}});
async function ensure(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page TEXT, source TEXT, medium TEXT, campaign TEXT,
    referrer TEXT, created_at TEXT
  )`).run();
}
export async function onRequestOptions(){ return new Response(null,{headers:cors}); }
export async function onRequestPost(context){
  const {request, env}=context;
  if(!env.DB) return json({ok:false,error:'not configured'},503);
  let body={}; try{ body=await request.json(); }catch{}
  const page=String(body.page||'unknown').slice(0,200);
  const source=String(body.source||'direct').slice(0,100);
  const medium=String(body.medium||'').slice(0,100);
  const campaign=String(body.campaign||'').slice(0,100);
  const referrer=String(body.referrer||'').slice(0,300);
  await ensure(env.DB);
  await env.DB.prepare('INSERT INTO visits (page,source,medium,campaign,referrer,created_at) VALUES (?,?,?,?,?,?)')
    .bind(page,source,medium,campaign,referrer,new Date().toISOString()).run();
  const row=await env.DB.prepare('SELECT COUNT(*) AS c FROM visits WHERE page=?').bind(page).first();
  const total=await env.DB.prepare('SELECT COUNT(*) AS c FROM visits').first();
  return json({ok:true,page,page_visits:row?row.c:0,total_visits:total?total.c:0});
}
export async function onRequestGet(context){
  const {request, env}=context;
  if(!env.DB || !env.ADMIN_KEY) return json({ok:false,error:'not configured'},503);
  if(request.headers.get('x-admin-key')!==env.ADMIN_KEY) return json({ok:false,error:'unauthorized'},401);
  await ensure(env.DB);
  const byPage=await env.DB.prepare('SELECT page, COUNT(*) AS visits FROM visits GROUP BY page ORDER BY visits DESC').all();
  const bySource=await env.DB.prepare('SELECT source, medium, COUNT(*) AS visits FROM visits GROUP BY source, medium ORDER BY visits DESC').all();
  const total=await env.DB.prepare('SELECT COUNT(*) AS c FROM visits').first();
  return json({ok:true,total_visits:total?total.c:0,by_page:byPage.results||[],by_source:bySource.results||[]});
}
