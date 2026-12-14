import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
// The real console shell and script run in Chromium. Only the /api/ routes are simulated, with the gateway's
// audit key contract: the full key appears once in the create response and never in a list.
const env={CONSOLE_ENABLE_MOCK_IDENTITY:'true',CONSOLE_ENVIRONMENT:'development',CONSOLE_MOCK_SUBJECT:'test',CONSOLE_MOCK_TENANT_ID:'acme'};
const LIMIT=3;
const SECRET='aa_audit_'+'Zk3_-'.repeat(9).slice(0,43);
let role:'owner'|'operator'|'viewer'='owner';
let keys:any[]=[];
const calls:string[]=[];
const secretSeen:string[]=[];
const server=createServer(async(req,res)=>{
 const url=new URL(req.url!,'http://localhost');
 if(!url.pathname.startsWith('/api/')){const out=await worker.fetch(new Request(url),env);res.statusCode=out.status;out.headers.forEach((v,k)=>res.setHeader(k,v));res.end(Buffer.from(await out.arrayBuffer()));return;}
 let body='';for await(const chunk of req)body+=chunk;
 calls.push(`${req.method} ${url.pathname}`);
 let value:any={};
 const revoke=/^\/api\/console\/onboarding\/tenants\/acme\/audit-keys\/([^/]+)\/revoke$/.exec(url.pathname);
 if(url.pathname==='/api/console/session')value={tenant_id:'acme',email:'owner@example.com',workspace_mode:'directory',memberships:['acme','beta'].map(id=>({tenant:{tenant_id:id,display_name:id},membership:{role}}))};
 else if(url.pathname==='/api/console/onboarding/tenants/beta/setup')value={schema_version:'agentaction.tenant-setup.v1',tenant_id:'beta',membership:{role},sources:[],members:[],invitations:[],ingestion:{observed:false},...(role==='owner'?{audit_keys:[],audit_key_limit:LIMIT}:{})};
 else if(url.pathname==='/api/console/onboarding/tenants/acme/setup')value={schema_version:'agentaction.tenant-setup.v1',tenant_id:'acme',membership:{role},sources:[],members:[],invitations:[],ingestion:{observed:false,last_observed_at:null,last_event_type:null,last_agent_id:null},...(role==='owner'?{audit_keys:keys,audit_key_limit:LIMIT}:{})};
 else if(req.method==='POST'&&url.pathname==='/api/console/onboarding/tenants/acme/audit-keys'){
  if(role!=='owner'){res.statusCode=403;value={error:{code:'audit_keys_owner_required',message:'Only workspace owners can manage audit keys.'}};}
  else if(keys.filter(k=>!k.revoked_at).length>=LIMIT){res.statusCode=409;value={error:'a workspace can have at most 3 active audit keys; revoke one first'};}
  else{const label=JSON.parse(body).label;if(label==='slow')await new Promise(r=>setTimeout(r,600));const key=SECRET.slice(0,-1)+String(keys.length);secretSeen.push(key);keys.unshift({key_id:'akey_'+(keys.length+1),label,prefix:key.slice(0,13),created_at:'2026-12-14T09:30:00.000Z',last_used_at:keys.length===1?'2026-12-14T10:00:00.000Z':null,revoked_at:null,status:'active'});res.statusCode=201;value={key,audit_key:keys[0]};}
 }
 else if(req.method==='POST'&&revoke){const target=keys.find(k=>k.key_id===revoke[1]);if(!target)res.statusCode=404;else{Object.assign(target,{revoked_at:'2026-12-14T11:00:00.000Z',status:'revoked'});value={audit_key:target};}}
 else if(url.pathname.endsWith('/activity'))value={schema_version:'agentaction.activity-page.v1',tenant_id:'acme',events:[],pagination:{}};
 else if(url.pathname.endsWith('/evals'))value={schema_version:'agentaction.tenant-evals.v1',definitions:[],assignments:[]};
 else {res.statusCode=404;value={error:'fixture route unavailable'};}
 res.setHeader('content-type','application/json');res.end(JSON.stringify(value));
});
await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${(server.address() as any).port}`;
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})});
const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:['clipboard-read','clipboard-write'],baseURL:base});
const page=await context.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
const dialogs:string[]=[];let acceptDialog=false;
page.on('dialog',async d=>{dialogs.push(d.message());if(acceptDialog)await d.accept();else await d.dismiss();});
const card=page.locator('[data-audit-keys-card]');
try {
 // Owner: create, see the key once, copy it, and find it only as a prefix afterwards.
 await page.goto(base+'/#setup');
 await page.getByRole('heading',{name:'Workspace settings',exact:true}).waitFor();
 await card.getByRole('heading',{name:'Audit keys',exact:true}).waitFor();
 await card.getByText('No audit keys yet.',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-audit-key-secret]').isHidden(),true);
 assert.match(await card.innerText(),/read-only access to this workspace's audit events/);
 await card.getByLabel('Label').fill('Log exporter');
 await card.getByRole('button',{name:'Create audit key',exact:true}).click();
 const secretPanel=page.locator('[data-audit-key-secret]');
 await secretPanel.waitFor();
 assert.equal((await page.locator('[data-audit-key-value]').textContent()),secretSeen[0]);
 assert.match(await secretPanel.innerText(),/You won't see this again/);
 await secretPanel.getByRole('button',{name:'Copy key',exact:true}).click();
 await secretPanel.getByRole('button',{name:'Copied',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),secretSeen[0]);
 let row=card.locator('[data-audit-key-id=akey_1]');
 const rowText=await row.innerText();
 assert.match(rowText,/Log exporter/);assert.match(rowText,/aa_audit_Zk3_…/);assert.match(rowText,/created\s+Dec 14, 2026/i);assert.match(rowText,/last used\s+never/i);assert.match(rowText,/Active/);
 assert.equal(rowText.includes(secretSeen[0]),false);
 assert.equal(await page.locator('[data-audit-key-label]').inputValue(),'');
 await page.screenshot({path:'/tmp/agentaction-audit-keys-secret-desktop.png',fullPage:true});
 await secretPanel.getByRole('button',{name:'I saved the key',exact:true}).click();
 assert.equal(await secretPanel.isHidden(),true);
 assert.equal(await page.locator('[data-audit-key-value]').textContent(),'');
 // A reload cannot bring the secret back; the list keeps only metadata.
 await page.reload();
 await card.getByText('Log exporter',{exact:true}).waitFor();
 assert.equal(await secretPanel.isHidden(),true);
 assert.equal((await page.content()).includes(secretSeen[0]),false);
 // Create a second key to see status and last-used rendering, then fill the cap.
 for(const label of ['SIEM','CI check']){await card.getByLabel('Label').fill(label);await card.getByRole('button',{name:'Create audit key',exact:true}).click();await page.locator('[data-audit-key-secret]').waitFor();await page.locator('[data-dismiss-audit-key]').click();}
 assert.equal(await card.locator('[data-audit-key-id]').count(),3);
 assert.match(await page.locator('[data-audit-key-limit]').innerText(),/3 of 3 active keys used/);
 assert.equal(await card.getByRole('button',{name:'Create audit key',exact:true}).isDisabled(),true);
 // Revoking asks first. Dismissing the confirmation changes nothing.
 row=card.locator('[data-audit-key-id=akey_1]');
 const postsBefore=calls.filter(c=>c.endsWith('/revoke')).length;
 await row.getByRole('button',{name:'Revoke',exact:true}).click();
 await page.waitForTimeout(150);
 assert.equal(dialogs.length,1);assert.match(dialogs[0],/Revoke audit key "Log exporter"\?.*immediately/);
 assert.equal(calls.filter(c=>c.endsWith('/revoke')).length,postsBefore);
 assert.match(await row.innerText(),/Active/);
 acceptDialog=true;
 await row.getByRole('button',{name:'Revoke',exact:true}).click();
 await row.getByText('Revoked',{exact:true}).first().waitFor();
 assert.equal(dialogs.length,2);
 assert.match(await row.innerText(),/can no longer read audit events/);
 assert.equal(await row.getByRole('button',{name:'Revoke',exact:true}).count(),0);
 await page.getByText('Audit key revoked',{exact:true}).waitFor();
 assert.match(await page.locator('[data-audit-key-limit]').innerText(),/2 of 3 active keys used/);
 assert.equal(await card.getByRole('button',{name:'Create audit key',exact:true}).isDisabled(),false);
 // A refused create reports the reason instead of failing silently.
 for(const label of ['one more']){await card.getByLabel('Label').fill(label);await card.getByRole('button',{name:'Create audit key',exact:true}).click();await page.locator('[data-audit-key-secret]').waitFor();await page.locator('[data-dismiss-audit-key]').click();}
 await card.getByLabel('Label').fill('over the cap');
 await page.evaluate(()=>{(document.querySelector('[data-create-audit-key-button]') as HTMLButtonElement).disabled=false;});
 await card.getByRole('button',{name:'Create audit key',exact:true}).click();
 await page.getByText('Audit key creation failed',{exact:true}).waitFor();
 assert.match(await page.locator('[data-setup-message-detail]').innerText(),/at most 3 active audit keys/);
 // Mobile layout keeps the section inside the viewport.
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(150);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:'/tmp/agentaction-audit-keys-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:1000});
 // A key requested for one workspace is never shown under another. The switcher is locked while the request
 // is pending; a switch forced around that lock yields a notice that names the key's own workspace.
 keys=[];await page.goto(base+'/#setup');await page.reload();
 await card.getByText('No audit keys yet.',{exact:true}).waitFor();
 await page.locator('[data-tenant-select]').selectOption('acme');
 await card.getByLabel('Label').fill('slow');
 await card.getByRole('button',{name:'Create audit key',exact:true}).click();
 assert.equal(await page.locator('[data-tenant-select]').isDisabled(),true);
 await page.evaluate(()=>{const select=document.querySelector('[data-tenant-select]') as HTMLSelectElement;select.disabled=false;select.value='beta';select.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.getByText('Audit key created for workspace acme',{exact:true}).waitFor();
 const slowKey=secretSeen.at(-1)!;
 assert.match(await page.locator('[data-setup-message-detail]').innerText(),new RegExp('belongs to acme, not the workspace now selected.*'+slowKey));
 assert.equal(await page.locator('[data-audit-key-secret]').isHidden(),true);
 assert.equal(await page.locator('[data-audit-key-value]').textContent(),'');
 assert.equal(await page.locator('[data-tenant-select]').isDisabled(),false);
 assert.equal(await page.locator('[data-tenant-select]').inputValue(),'beta');
 assert.equal(await card.locator('[data-audit-key-id]').count(),0);
 // Operators and viewers: no audit key section, no audit key request.
 for(const lesser of ['operator','viewer'] as const){
  role=lesser;calls.length=0;await page.goto(base+'/#setup');await page.reload();
  await page.getByRole('heading',{name:'Workspace settings',exact:true}).waitFor();
  await page.locator('[data-tenant-setup]').waitFor({state:'visible'});
  assert.equal(await card.isHidden(),true,lesser);
  assert.equal(await page.getByText('Audit keys',{exact:true}).isVisible(),false,lesser);
  assert.equal(calls.some(c=>c.includes('/audit-keys')),false,lesser);
 }
 assert.deepEqual(errors,[]);
 console.log('audit keys browser acceptance passed');
} finally { await browser.close();server.close(); }
