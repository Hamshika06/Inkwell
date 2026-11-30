// Run: node --experimental-vm-modules --test tests/extension.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

class Element {
  constructor(tag = '') { this.tag = tag; this.children = []; this.attrs = {}; this.events = {}; this.value = ''; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, fn) { this.events[k] = fn; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  get textContent() { return this.children.map((x) => x instanceof Element ? x.textContent : String(x)).join(''); }
  set textContent(v) { this.children = [v]; }
}
const event = () => ({ addListener() {} });
async function harness(seed = {}) {
  const store = { ...seed };
  const root = new Element('main'), header = new Element('button'), list = new Element('ul');
  const opened = [], badges = [], notifications = [];
  const storage = (data) => ({
    async get(keys) {
      if (keys === null) return { ...data };
      const defaults = typeof keys === 'object' && !Array.isArray(keys) ? keys : {};
      return Object.fromEntries((Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(defaults)).map((k) => [k, data[k] ?? defaults[k]]));
    },
    async set(patch) { Object.assign(data, patch); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]; },
    async clear() { for (const key of Object.keys(data)) delete data[key]; },
  });
  const chrome = {
    storage: { local: storage(store), session: storage({}), onChanged: event() },
    runtime: { id: 'test', getURL: (s) => `chrome-extension://test/${s}`, onMessage: event(), onInstalled: event(), onStartup: event(),
      sendMessage: async (message) => { if (message.type === 'badge') badges.push(message); return { ok: true, value: true }; } },
    tabs: { query: async () => [{ id: 1, url: 'https://pigeonpost.example/signup' }], create: async (opts) => opened.push(opts), onUpdated: event(), onActivated: event() },
    scripting: { executeScript: async () => [{ result: null }] },
    permissions: { onAdded: event(), onRemoved: event() },
    alarms: { onAlarm: event() }, notifications: { onClicked: event(), create: async (id, data) => notifications.push({id, ...data}), getAll: async () => ({}), clear: async () => {} },
    action: { setBadgeText: async (b) => badges.push(b), setBadgeBackgroundColor: async () => {} },
  };
  const context = vm.createContext({ chrome, console, URL, URLSearchParams, TextEncoder, AbortSignal, AbortController, crypto: webcrypto, Node: Element,
    document: { createElement: (tag) => new Element(tag), getElementById: (id) => id === 'view' ? root : id === 'list' ? list : header, querySelectorAll: () => [] },
    location: { search: '' }, window: { close() {} }, navigator: { clipboard: { writeText: async () => {} } },
    fetch: async () => ({ ok: true, json: async () => ({ enabled: false }) }),
    setTimeout, clearTimeout, setInterval: () => {}, matchMedia: () => ({ matches: true }) });
  const modules = new Map();
  async function load(name) {
    if (modules.has(name)) return modules.get(name);
    let source = await fs.readFile(new URL(`../extension/${name}`, import.meta.url), 'utf8');
    if (name === 'popup.js') source += '\nglobalThis.__test = { cardView, rightsView, trackRequest, listRequests, S, openDetails, summaryView, api, showResult };';
    if (name === 'background.js') source += '\nglobalThis.__test = { syncAuth, connected, signOut, checkRequests, restoreBadge };';
    const mod = new vm.SourceTextModule(source, { context, identifier: name });
    modules.set(name, mod);
    await mod.link((specifier) => load(specifier.replace('./', '')));
    return mod;
  }
  const run = (code) => vm.runInContext(`with (__test) { ${code} }`, context);
  const evaluate = async (name) => { const mod = await load(name); await mod.evaluate(); await new Promise((r) => setTimeout(r, 10)); return mod.namespace; };
  return { store, root, list, opened, badges, notifications, run, evaluate };
}
const result = {
  site: 'Pigeonpost', url: 'https://pigeonpost.example/privacy', at: Date.now(), fixes: [{ kind: 'delete', source: 'policy', url: 'https://pigeonpost.example/delete', label: 'Delete account' }],
  report: { checks: [
    { id: 'sharing', title: 'Shares your data', tone: 'bad', label: 'Yes', evidence: [] },
    { id: 'delete', title: 'Lets you delete your data', tone: 'good', label: 'Yes', evidence: [{ text: 'You can delete your data in Settings.', segment_id: 5 }] },
    { id: 'optout', title: 'Lets you opt out', tone: 'good', label: 'Yes', evidence: [{ text: 'You can opt out in Privacy settings.' }] },
    { id: 'retention', title: 'Retention', tone: 'warn', label: 'Not mentioned', evidence: [] },
  ], steps: [{ kind: 'request_delete', to: 'privacy@pigeonpost.example' }] },
};

test('rights require positive evidence; access is not invented from contact details', async () => {
  const h = await harness(); const rights = await h.evaluate('rights.js');
  assert.equal(rights.rightFor({ id: 'delete', tone: 'good', evidence: [] }), null);
  assert.equal(rights.rightFor({ id: 'delete', tone: 'warn', evidence: [{ text: 'Maybe' }] }), null);
  assert.equal(rights.accessCheck('Contact our privacy team.'), null);
  assert.equal(rights.accessCheck('You can request a copy of your personal data.').id, 'access');
  assert.equal(rights.accessCheck('You cannot request a copy of your data.'), null);
  assert.equal(rights.safeUrl('javascript:alert(1)'), null);
  assert.equal(rights.safeUrl('https://example.com/privacy'), 'https://example.com/privacy');
});

test('calendar-month targets clamp at month ends; US target is 45 days', async () => {
  const h = await harness(); const { dueDate } = await h.evaluate('rights.js');
  assert.equal(new Date(dueDate(Date.parse('2028-01-31T12:00:00Z'), 'eu')).toISOString(), '2028-02-29T12:00:00.000Z');
  assert.equal(new Date(dueDate(Date.parse('2027-01-31T12:00:00Z'), 'eu')).toISOString(), '2027-02-28T12:00:00.000Z');
  assert.equal(dueDate(1000, 'us'), 1000 + 45 * 86400000);
});

test('saved site opens summary, rights show route and exact paragraph, requests need confirmation and deduplicate', async () => {
  const h = await harness({ auth:{uid:'sample',name:'Alex'}, 'result:https://pigeonpost.example': result });
  await h.evaluate('popup.js');
  assert.match(h.root.textContent, /1 risky practice/);
  assert.match(h.root.textContent, /See all 4 answers/);
  h.run('cardView()');
  assert.match(h.root.textContent, /Delete my data →/);
  await h.run('rightsView("delete")');
  assert.match(h.root.textContent, /Quickest: their own request page/);
  assert.match(h.root.textContent, /¶6/);
  assert.match(h.root.textContent, /privacy@pigeonpost.example/);
  assert.equal((await h.run('listRequests()')).length, 0);
  await h.run('trackRequest("delete", "privacy@pigeonpost.example", "Delete", document.createElement("div"))');
  await h.run('trackRequest("delete", "privacy@pigeonpost.example", "Delete", document.createElement("div"))');
  assert.equal((await h.run('listRequests()')).length, 1);
  await h.run('rightsView("optout")');
  assert.match(h.root.textContent, /Don’t sell or share/);
  assert.doesNotMatch(h.root.textContent, /Unsubscribe from marketing/);
});

test('missing email offers policy contact section, never a fabricated email', async () => {
  const noEmail = structuredClone(result); noEmail.report.steps = []; noEmail.fixes = [];
  const h = await harness({ auth:{uid:'sample'}, 'result:https://pigeonpost.example': noEmail }); await h.evaluate('popup.js'); await h.run('rightsView("delete")');
  assert.match(h.root.textContent, /no request email address/);
  assert.doesNotMatch(h.root.textContent, /Open in email/);
});

test('requests are isolated by account and guest mode', async () => {
  const h = await harness({ auth: { uid: 'alice' } }); const common = await h.evaluate('common.js');
  await common.saveRequests([{ id: 'alice-request' }]);
  h.store.auth = { uid: 'bob' }; assert.equal((await common.listRequests()).length, 0);
  delete h.store.auth; assert.equal((await common.listRequests()).length, 0);
  h.store.auth = { uid: 'alice' }; assert.equal((await common.listRequests())[0].id, 'alice-request');
});

test('overdue requests have reminder drafts and next steps; forms never become mailto recipients', async () => {
  const h = await harness({ auth:{uid:'sample'}, 'requests:sample': [{ id:'r1', company:'Pigeonpost', title:'Delete my data', to:'Website form', subject:'Delete', remindedAt:Date.now(), sentAt:Date.now()-50*86400000, dueAt:Date.now()-5*86400000, status:'waiting', policy:result.url }] });
  await h.evaluate('requests.js');
  assert.match(h.list.textContent, /Overdue/);
  assert.match(h.list.textContent, /Ready-written reminder/);
  assert.match(h.list.textContent, /Find your state’s attorney general/);
  assert.match(h.list.textContent, /Mark answered/);
  assert.doesNotMatch(h.list.textContent, /Send reminder/);
});

test('auth bridge rejects foreign origins and accepts same-origin sign-in', async () => {
  const h = await harness(); await h.evaluate('background.js');
  assert.equal(await h.run('syncAuth({uid:"alice",refreshToken:"token",apiKey:"key"}, {url:"https://evil.example/"})'), false);
  assert.equal(h.store.auth, undefined);
  assert.equal(await h.run('syncAuth({uid:"alice",refreshToken:"token",apiKey:"key"}, {url:"https://inkwell-846713605562.us-east1.run.app/app.html"})'), true);
  assert.equal(h.store.auth.uid, 'alice');
  await h.run('signOut(true)');
  assert.equal(h.store.auth, undefined);
  assert.match(h.opened[0].url, /mode=signout/);
});


test('toolbar badge restores saved concern counts without reading a page', async () => {
  const h = await harness({ auth:{uid:'sample',name:'Alex'}, 'result:https://pigeonpost.example': result }); await h.evaluate('background.js');
  await h.run('restoreBadge(1, "https://pigeonpost.example/signup")');
  assert.equal(h.badges.at(-1).text, '1');
  await h.run('restoreBadge(1, "https://other.example/")');
  assert.equal(h.badges.at(-1).text, '');
});

test('reminders run five days before the target, do not repeat, and ignore completed requests', async () => {
  const now = Date.now();
  const h = await harness({ 'requests:guest': [
    {id:'soon', company:'Pigeonpost', title:'Delete', status:'waiting', dueAt:now + 4*86400000},
    {id:'late', company:'Read', title:'Copy', status:'waiting', dueAt:now - 86400000},
    {id:'done', company:'Shop', title:'Delete', status:'done', dueAt:now - 86400000},
  ] });
  await h.evaluate('background.js'); await h.run('checkRequests()'); await h.run('checkRequests()');
  assert.equal(h.notifications.length, 2);
  assert.match(h.notifications[0].title, /five days/);
  assert.match(h.notifications[1].title, /late/);
});


test('main policy card shows the dynamic three-out-of-eight bar, deletion steps do not', async () => {
  const report = structuredClone(result);
  report.report.checks = [
    ...report.report.checks,
    { id:'sale', title:'Sale', tone:'bad' },
    { id:'ads', title:'Ads', tone:'bad' },
    { id:'location', title:'Location', tone:'good' },
    { id:'changes', title:'Changes', tone:'good' },
    { id:'access', title:'Get a copy', tone:'good', evidence:[{text:'You can request a copy of your data.'}] },
  ];
  const h = await harness({ auth:{uid:'sample'}, 'result:https://pigeonpost.example': report });
  await h.evaluate('popup.js'); h.run('cardView()');
  assert.match(h.root.textContent, /3 out of 8 risky practices/);
  const all = (node) => [node, ...node.children.filter((c) => c instanceof Element).flatMap(all)];
  const bar = all(h.root).find((node) => node.className === 'summary-card policy-bar');
  const cells = all(bar).filter((node) => node.tag === 'i');
  assert.equal(cells.length, 8);
  assert.equal(cells.filter((node) => node.className === 'red').length, 3);
  await h.run('rightsView("delete")');
  assert.doesNotMatch(h.root.textContent, /out of 8 risky practices/);
});


test('legacy deployed website handoff connects through the bridge without a uid', async () => {
  const h = await harness(); await h.evaluate('background.js');
  h.run('globalThis.setTimeout = () => 0'); // Do not close a real tab in this harness.
  const listeners = [], posted = [];
  const origin = 'https://inkwell-846713605562.us-east1.run.app';
  const page = {};
  const bridge = vm.createContext({ window: page, location: { origin, pathname:'/connect.html' },
    addEventListener: (type, handler) => { if (type === "message") listeners.push(handler); }, removeEventListener: () => {},
    postMessage: (message) => posted.push(message),
    chrome: { runtime: { sendMessage: async (message) => {
      try { return { ok:true, value:await h.run(`connected(${JSON.stringify(message.auth)}, {url:${JSON.stringify(origin + '/connect.html')}})`) }; }
      catch (error) { return { ok:false, error:error.message }; }
    } } },
  });
  vm.runInContext(await fs.readFile(new URL('../extension/bridge.js', import.meta.url), 'utf8'), bridge);
  await listeners[0]({source:page, origin, data:{source:'inkwell-page', type:'connect', refreshToken:'test-token', apiKey:'test-key', email:'legacy@example.com', name:'Legacy'}});
  assert.equal(posted.at(-1).type, 'connected');
  assert.equal(h.store.auth.email, 'legacy@example.com');
  // A later legacy handoff retains an already-known uid and saved reports for this user.
  h.store.auth.uid = 'legacy-user'; h.store['result:retained'] = { at:1 };
  await listeners[0]({source:page, origin, data:{source:'inkwell-page', type:'connect', refreshToken:'test-token', apiKey:'test-key', email:'legacy@example.com'}});
  assert.equal(h.store.auth.uid, 'legacy-user');
  assert.ok(h.store['result:retained']);
  // Incomplete data produces an error response rather than a silent timeout.
  await listeners[0]({source:page, origin, data:{source:'inkwell-page', type:'connect'}});
  assert.equal(posted.at(-1).type, 'connect-error');
  assert.match(posted.at(-1).error, /incomplete sign-in data/);
});

test('website sign-out waits for bridge acknowledgment and clears the extension session', async () => {
  const h = await harness({ auth:{uid:'alice', email:'alice@example.com', refreshToken:'test', apiKey:'test'},
    'result:https://pigeonpost.example':result, 'requests:alice':[{id:'private-request'}] });
  await h.evaluate('background.js');
  const listeners = new Set(), timers = new Map();
  const origin = 'https://inkwell-846713605562.us-east1.run.app';
  let nextTimer = 0;
  const page = {
    addEventListener: (type, fn) => { if (type === "message") listeners.add(fn); }, removeEventListener: (_, fn) => listeners.delete(fn),
    postMessage: (data) => { for (const fn of [...listeners]) fn({source:page, origin, data}); },
  };
  const ctx = vm.createContext({ window:page, location:{origin, pathname:'/app.html'}, crypto:webcrypto,

    setTimeout: (fn) => { timers.set(++nextTimer,fn); return nextTimer; }, clearTimeout:(id) => timers.delete(id),
    addEventListener:page.addEventListener, postMessage:page.postMessage,
    chrome:{runtime:{sendMessage:async (message) => ({ok:true, value:await h.run(`syncAuth(${JSON.stringify(message.auth)}, {url:${JSON.stringify(origin+'/app.html')}})`)})}},
  });
  const auth = new vm.SourceTextModule(await fs.readFile(new URL('../web/auth.js',import.meta.url),'utf8'), {context:ctx});
  await auth.link(() => { throw new Error('Unexpected static import'); }); await auth.evaluate();
  vm.runInContext(await fs.readFile(new URL('../extension/bridge.js',import.meta.url),'utf8'),ctx);
  assert.equal(await auth.namespace.syncExtensionSignOut(), true);
  assert.equal(h.store.auth, undefined);
  assert.equal(h.store['result:https://pigeonpost.example'], undefined);
  assert.equal(h.store['requests:alice'][0].id, 'private-request');
  assert.equal(timers.size,0);
  // Without a bridge, the bounded timeout allows the website sign-out to finish.
  listeners.clear();
  const pending = auth.namespace.syncExtensionSignOut();
  [...timers.values()][0]();
  assert.equal(await pending,false);
  assert.equal(listeners.size,0);
});

test('website bridge stays passive until the deployed website sends an auth event', async () => {
  const listeners = [], messages = [];
  const page = {};
  const origin = 'https://inkwell-846713605562.us-east1.run.app';
  const ctx = vm.createContext({ window:page, location:{origin,pathname:'/app.html'},
    addEventListener:(type,fn)=>listeners.push(fn), postMessage:()=>{},
    chrome:{runtime:{sendMessage:async(message)=>{messages.push(message); return {ok:true,value:true};}}},
  });
  // No timers or script-injection APIs: loading the bridge must not require either.
  vm.runInContext(await fs.readFile(new URL('../extension/bridge.js',import.meta.url),'utf8'),ctx);
  assert.equal(messages.length,0);
  await listeners[0]({source:page,origin,data:{source:'inkwell-page',type:'auth-state',auth:null}});
  assert.equal(messages.length,1);
  assert.equal(messages[0].type,'auth-state');
  assert.equal(messages[0].auth,null);
});

test('scanner preserves Rocket Money hash routes and strips ordinary section anchors', async () => {
  const anchors = [
    {href:'https://rocketaccount.com/#/privacy-policy',textContent:'Privacy policy'},
    {href:'https://rocketaccount.com/#/privacy-policy',textContent:'Privacy policy'},
    {href:'https://example.com/privacy#collection',textContent:'Privacy Policy'},
    {href:'https://example.com/#!/privacy',textContent:'Privacy Notice'},
  ].map((a)=>({...a,getAttribute:()=>null}));
  const ctx = vm.createContext({ URL, window:{location:{href:'https://www.rocketmoney.com/',origin:'https://www.rocketmoney.com'}},
    document:{title:'Rocket Money',querySelectorAll:(selector)=>selector==='a[href]' ? anchors : []},
    navigator:{permissions:{query:async()=>({state:'prompt'})}},
  });
  const mod = new vm.SourceTextModule(await fs.readFile(new URL('../extension/scan.js',import.meta.url),'utf8'),{context:ctx});
  await mod.link(()=>{}); await mod.evaluate();
  const scan = await mod.namespace.scanPage();
  assert.equal(scan.policy[0].url,'https://rocketaccount.com/#/privacy-policy');
  assert.equal(scan.policy.filter((p)=>p.url==='https://rocketaccount.com/#/privacy-policy').length,1);
  assert.ok(scan.policy.some((p)=>p.url==='https://example.com/privacy'));
  assert.ok(scan.policy.some((p)=>p.url==='https://example.com/#!/privacy'));
});

test('scanner finds a Privacy footer in open web components and accessible frames', async () => {
  const policy = 'https://www.bestbuy.com/site/help-topics/privacy-policy/pcmcat204400050062.c?id=pcmcat204400050062';
  const anchor = (text,href)=>({textContent:text,href,getAttribute:()=>null});
  const shadow = {querySelectorAll:(s)=>s==='a[href]' ? [
    anchor('State Privacy Rights','https://www.bestbuy.com/privacy/state-rights'),
    anchor('Health Data Privacy','https://www.bestbuy.com/privacy/health'),
    anchor('Privacy',policy),
  ] : []};
  const frame = {querySelectorAll:(s)=>s==='a[href]' ? [anchor('Privacy Notice','https://www.bestbuy.com/other-notice')] : []};
  const blockedFrame = {tagName:'IFRAME',get contentDocument(){throw new Error('Cross-origin');}};
  const document = {title:'Best Buy',querySelectorAll:(s)=>s==='*' ? [
    {shadowRoot:shadow},{tagName:'IFRAME',contentDocument:frame},blockedFrame,
  ] : []};
  const ctx = vm.createContext({URL,document,window:{location:{href:'https://www.bestbuy.com/product/headphones',origin:'https://www.bestbuy.com'}},
    navigator:{permissions:{query:async()=>({state:'prompt'})}},
  });
  const mod = new vm.SourceTextModule(await fs.readFile(new URL('../extension/scan.js',import.meta.url),'utf8'),{context:ctx});
  await mod.link(()=>{});await mod.evaluate();
  const scan = await mod.namespace.scanPage();
  assert.ok(scan.policy.some((p)=>p.url===policy));
  assert.ok(scan.policy.some((p)=>p.url==='https://www.bestbuy.com/other-notice'));
  assert.ok(!scan.policy.some((p)=>/state-rights|health/.test(p.url)));
});

test('scanner prefers the main Privacy label and keeps the strongest duplicate label', async()=>{
  const url = 'https://www.bestbuy.com/privacy';
  const anchors = [
    {textContent:'State Privacy Rights',href:'https://www.bestbuy.com/state-privacy'},
    {textContent:'Health Data Privacy',href:'https://www.bestbuy.com/health-privacy'},
    {textContent:'Privacy',href:url},
    {textContent:'Privacy Policy',href:url},
  ].map((a)=>({...a,getAttribute:()=>null}));
  const ctx = vm.createContext({URL,document:{title:'Best Buy',querySelectorAll:(s)=>s==='a[href]'?anchors:[]},
    window:{location:{href:'https://www.bestbuy.com/',origin:'https://www.bestbuy.com'}},navigator:{permissions:{query:async()=>({state:'prompt'})}}});
  const mod = new vm.SourceTextModule(await fs.readFile(new URL('../extension/scan.js',import.meta.url),'utf8'),{context:ctx});
  await mod.link(()=>{});await mod.evaluate();
  const scan = await mod.namespace.scanPage();
  assert.equal(scan.policy[0].url,url);
  assert.equal(scan.policy[0].text,'Privacy Policy');
  assert.equal(scan.policy.filter((p)=>p.url===url).length,1);
});

test('scanner loads a scroll-triggered footer once and restores the original position', async()=>{
  let footerLoaded = false;
  const scrolls = [];
  const policy = {textContent:'Privacy',href:'https://www.bestbuy.com/privacy',getAttribute:()=>null};
  const page = {scrollX:0,scrollY:180,innerHeight:800,location:{href:'https://www.bestbuy.com/product/headphones',origin:'https://www.bestbuy.com'},
    scrollTo:(position)=>{scrolls.push(position);if(position.top===5000)footerLoaded=true;}};
  const document = {title:'Best Buy',documentElement:{scrollHeight:5000,style:{scrollBehavior:'smooth'}},body:{scrollHeight:5000},
    querySelectorAll:(s)=>s==='a[href]' && footerLoaded ? [policy] : []};
  const ctx = vm.createContext({URL,document,window:page,setTimeout:(fn)=>queueMicrotask(fn),navigator:{permissions:{query:async()=>({state:'prompt'})}}});
  const mod = new vm.SourceTextModule(await fs.readFile(new URL('../extension/scan.js',import.meta.url),'utf8'),{context:ctx});
  await mod.link(()=>{});await mod.evaluate();
  const scan = await mod.namespace.scanPage();
  assert.equal(scan.policy[0].url,policy.href);
  assert.equal(scrolls.length,2);
  assert.equal(scrolls[1].top,180);
  assert.equal(document.documentElement.style.scrollBehavior,'smooth');
  // With the footer already loaded, the next scan never scrolls.
  await mod.namespace.scanPage();
  assert.equal(scrolls.length,2);
});

test('signed-out visitors see a summary and sign-up prompt, never action steps or quick wins', async()=>{
  const h = await harness({'result:https://pigeonpost.example':result});
  await h.evaluate('popup.js');
  h.run('S.config={enabled:true,guest:false};S.scan={signup:true,tips:[{kind:"email"}],location:"granted"};summaryView()');
  assert.match(h.root.textContent,/1 risky practice/);
  assert.match(h.root.textContent,/Sign up free to see the next steps/);
  assert.doesNotMatch(h.root.textContent,/See all 4 answers|Use a hidden email|Delete my data →/);
  h.run('cardView()');
  assert.match(h.root.textContent,/Create a free account or sign in/);
  await h.run('rightsView("delete")');
  assert.doesNotMatch(h.root.textContent,/Quickest:|privacy@pigeonpost/);
  await h.run('trackRequest("delete","privacy@example.com","Delete",document.createElement("div"))');
  assert.equal((await h.run('listRequests()')).length,0);
});

test('anonymous summary requests omit authorization and cache no detailed rights data', async()=>{
  const h = await harness();await h.evaluate('popup.js');
  h.run('S.config={enabled:true,guest:false};globalThis.calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,options});return {ok:true,status:200,json:async()=>({summary:{checks:[{id:"sharing",title:"Shares data",tone:"bad"}]}})}}');
  await h.run('api("/summary",{text:"We share your data."})');
  assert.equal(h.run('calls[0].options.headers.Authorization'),undefined);
  await h.run('showResult({text:"You can request a copy of your personal data.",url:"https://pigeonpost.example/privacy",fixes:[{kind:"delete",url:"https://pigeonpost.example/delete"}]},{checks:[{id:"sharing",title:"Shares data",tone:"bad"}]},true)');
  const cached = h.store['result:https://pigeonpost.example'];
  assert.equal(cached.summaryOnly,true);
  assert.equal(cached.fixes.length,0);
  assert.equal(cached.flows,null);
  assert.equal(cached.report.checks.length,1);
});

test('signing in upgrades a cached guest summary before opening the detailed answers', async()=>{
  const summary={...result,summaryOnly:true,report:{checks:[{id:'sharing',title:'Shares data',tone:'bad'}]},fixes:[]};
  const h=await harness({auth:{uid:'signed-in'},'result:https://pigeonpost.example':summary});await h.evaluate('popup.js');
  h.run('S.config={enabled:false};globalThis.fetch=async(url)=>({ok:true,status:200,json:async()=>url.endsWith("/fetch-policy") ? ({status:"ok",text:"You can delete your personal data.",url:"https://pigeonpost.example/privacy",fixes:[]}) : ({report:{checks:[{id:"delete",title:"Lets you delete your data",tone:"good",evidence:[{text:"You can delete your personal data."}]}],steps:[]}})})');
  await h.run('openDetails()');
  assert.match(h.root.textContent,/Delete my data →/);
  assert.equal(h.store['result:https://pigeonpost.example'].summaryOnly,false);
});
