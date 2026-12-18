// GCM lead registration. Patched 18 Dec 2026 (prepared, not yet deployed):
// 1. Consent is required by the backend and stored with its timestamp.
// 2. A WhatsApp failure can never block the other WhatsApp message or the saved lead.
// 3. Template parameters are single-line (Meta rejects newlines in parameters).
// 4. Age, status and program are validated on the server, not only in the form.

const param = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || '-';

async function sendWhatsAppAcknowledgment(env, lead, urn) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_TEMPLATE_NAME) return {sent:false, reason:'not_configured'};
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method:'POST',
      headers:{'authorization':`Bearer ${env.WHATSAPP_TOKEN}`,'content-type':'application/json'},
      body: JSON.stringify({
        messaging_product:'whatsapp', to:'91'+lead.mobile, type:'template',
        template:{name:env.WHATSAPP_TEMPLATE_NAME, language:{code:env.WHATSAPP_TEMPLATE_LANGUAGE||'en'},
          components:[{type:'body', parameters:[{type:'text',text:param(lead.name)},{type:'text',text:param(urn)}]}]}
      })
    });
    return {sent:res.ok, status:res.status};
  } catch { return {sent:false, reason:'request_failed'}; }
}

async function sendWhatsAppLeadAlert(env, lead, urn) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.ADMIN_WHATSAPP_NUMBER) return {sent:false, reason:'not_configured'};
  try {
    const ist=new Date(Date.now()+(5.5*60*60*1000));
    const stamp=ist.toUTCString().slice(5,22)+' IST';
    const values=[stamp,urn,lead.name,lead.mobile,lead.city,lead.state,lead.status,`${lead.status} ${lead.educationYear}`,lead.age,lead.height,lead.weight,lead.program,`${lead.source} / ${lead.medium}`];
    const res=await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,{method:'POST',headers:{'authorization':`Bearer ${env.WHATSAPP_TOKEN}`,'content-type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:String(env.ADMIN_WHATSAPP_NUMBER).replace(/\D/g,''),type:'template',template:{name:env.WHATSAPP_ALERT_TEMPLATE_NAME||'gcm_new_lead_alert',language:{code:env.WHATSAPP_TEMPLATE_LANGUAGE||'en'},components:[{type:'body',parameters:values.map(text=>({type:'text',text:param(text)}))}]}})});
    return {sent:res.ok,status:res.status};
  } catch { return {sent:false, reason:'request_failed'}; }
}

async function ensureSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT, urn TEXT UNIQUE NOT NULL, month_tag TEXT NOT NULL,
    lead_date TEXT NOT NULL, name TEXT NOT NULL, mobile TEXT UNIQUE NOT NULL, city TEXT, state TEXT,
    status TEXT, education_year TEXT, age TEXT, height TEXT, weight TEXT, program TEXT,
    source TEXT, medium TEXT, campaign TEXT, stage TEXT DEFAULT 'New', created_at TEXT NOT NULL,
    consent TEXT, consent_at TEXT)`).run();
  // Existing table (created before consent columns): add them once, ignore if present.
  for (const col of ['consent TEXT', 'consent_at TEXT']) {
    try { await db.prepare(`ALTER TABLE leads ADD COLUMN ${col}`).run(); } catch {}
  }
}

const STATUSES = ['12th Appearing','12th Pass','Graduate','Postgraduate','Working Professional'];
const PROGRAMS = ['A - Guaranteed International Placement Program (GIPP)','B - Domestic Placement Program'];

export async function onRequestPost(context) {
  const { request, env } = context;
  const json = (obj, status=200) => new Response(JSON.stringify(obj), {status, headers:{'content-type':'application/json','access-control-allow-origin':'https://global-career-mentor.pages.dev'}});
  if (!env.DB) return json({ok:false,error:'Registration system is not connected yet.'},503);
  let d;
  try { d = await request.json(); } catch { return json({ok:false,error:'Invalid request.'},400); }
  const clean = v => String(v||'').replace(/\s+/g,' ').trim().slice(0,120);
  const lead = {
    name: clean(d.name), mobile: clean(d.mobile).replace(/\D/g,''), city: clean(d.city), state: clean(d.state),
    status: clean(d.status), educationYear: clean(d.educationYear), age: clean(d.age),
    height: clean(d.height), weight: clean(d.weight), program: clean(d.program),
    source: clean(d.source)||'direct', medium: clean(d.medium)||'form', campaign: clean(d.campaign)||'gcm_lead_machine',
    consent: d.consent === true || d.consent === 'yes' || d.consent === 'Yes'
  };
  if (lead.mobile.length===12 && lead.mobile.startsWith('91')) lead.mobile=lead.mobile.slice(2);
  const ageNum = Number(lead.age);
  if (lead.name.length<3 || !/^[6-9]\d{9}$/.test(lead.mobile) || !lead.city || !lead.state ||
      !STATUSES.includes(lead.status) || !/^(19|20)\d{2}$/.test(lead.educationYear) ||
      !/^\d{1,2}$/.test(lead.age) || ageNum<15 || ageNum>60 ||
      !lead.height || !lead.weight || !PROGRAMS.includes(lead.program) || !lead.consent) {
    return json({ok:false,error:'Please complete all fields correctly.'},400);
  }
  await ensureSchema(env.DB);
  const existing = await env.DB.prepare('SELECT urn, month_tag FROM leads WHERE mobile=?').bind(lead.mobile).first();
  if (existing) return json({ok:true, urn:existing.urn, monthTag:existing.month_tag, duplicate:true});
  const ist = new Date(Date.now() + (5.5*60*60*1000));
  const yy = String(ist.getUTCFullYear()).slice(-2);
  const mm = String(ist.getUTCMonth()+1).padStart(2,'0');
  const dd = String(ist.getUTCDate()).padStart(2,'0');
  const leadDate = `${ist.getUTCFullYear()}-${mm}-${dd}`;
  const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  const monthTag = `GCM-${months[ist.getUTCMonth()]}'${yy}`;
  for (let attempt=0; attempt<5; attempt++) {
    const row = await env.DB.prepare('SELECT COUNT(*) AS c FROM leads WHERE lead_date=?').bind(leadDate).first();
    const seq = String(Number(row.c)+1).padStart(2,'0');
    const urn = `GCM/${yy}/${mm}/${dd}-${seq}`;
    try {
      const now = new Date().toISOString();
      await env.DB.prepare(`INSERT INTO leads (urn,month_tag,lead_date,name,mobile,city,state,status,education_year,age,height,weight,program,source,medium,campaign,created_at,consent,consent_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(urn,monthTag,leadDate,lead.name,lead.mobile,lead.city,lead.state,lead.status,lead.educationYear,lead.age,lead.height,lead.weight,lead.program,lead.source,lead.medium,lead.campaign,now,'yes',now).run();
      // Lead is saved. WhatsApp is best-effort and isolated: one failure blocks nothing.
      const whatsapp = await sendWhatsAppAcknowledgment(env, lead, urn);
      const alert = await sendWhatsAppLeadAlert(env, lead, urn);
      return json({ok:true, urn, monthTag, duplicate:false, whatsappSent:whatsapp.sent, alertSent:alert.sent});
    } catch(e) {
      const again = await env.DB.prepare('SELECT urn, month_tag FROM leads WHERE mobile=?').bind(lead.mobile).first();
      if (again) return json({ok:true, urn:again.urn, monthTag:again.month_tag, duplicate:true});
    }
  }
  return json({ok:false,error:'Registration could not be completed. Please try again.'},500);
}

export async function onRequestOptions(){return new Response(null,{headers:{'access-control-allow-origin':'https://global-career-mentor.pages.dev','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type'}});}
