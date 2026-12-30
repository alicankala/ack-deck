import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {posix} from 'node:path';
import ts from 'typescript';
import {IDBFactory} from 'fake-indexeddb';
function runtime(database=new IDBFactory(), extras={}){
  const modules={};function load(rawPath){const path=rawPath.replace(/\.ts$/,'');if(modules[path])return modules[path];const exports={};modules[path]=exports;const source=readFileSync(new URL('../../'+path+'.ts',import.meta.url),'utf8');runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,indexedDB:database,require:name=>name==='react'?{}:name==='adhan'?{Coordinates:class{},CalculationMethod:{Turkey:()=>({})},PrayerTimes:class{}}:load(posix.normalize(posix.join(posix.dirname(path),name))),structuredClone,crypto,URL,TextEncoder,TextDecoder,AbortSignal,Headers,Date,...extras});return exports;}return{load,database};
}
const task={text:'SD kart al',completed:false,dueDate:null,dueTime:null,reminder:false,dueAt:null,timezone:'UTC'};
const mutation=(kind,id,data,version=0)=>({mutationId:crypto.randomUUID(),kind,id,baseVersion:version,data,deleted:false});
test('80 işlemden sonra kalan yerel değişiklik sunucu verisiyle ezilmez ve yeniden açılışta devam eder', async () => {
  const env = runtime(), store = env.load('mobile/src/store');
  let state = { ...store.emptyState(), token: 'paired', cursor: 7, syncSchema: 8 };
  for (let i = 1; i <= 81; i++) {
    state = store.enqueue(state, mutation('tasks', 't', { ...task, text: String(i) }));
  }
  let pulls = 0, pushes = 0;
  const request = async (_, path, options) => {
    if (path === 'mutations') {
      const m = JSON.parse(options.body);
      pushes++;
      return { record: { kind: m.kind, id: m.id, data: m.data, version: m.baseVersion + 1, updatedAt: 1, deleted: false } };
    }
    pulls++;
    return { records: [], cursor: 8, more: false };
  };
  const first = await store.synchronize(state, request);
  assert.equal(pulls, 0);
  assert.equal(first.queue.length, 1);
  assert.equal(first.records[0].data.text, '81');
  assert.equal(first.cursor, 7);
  const reloaded = await runtime(env.database).load('mobile/src/store').readState();
  const final = await store.synchronize(reloaded, request);
  assert.equal(final.queue.length, 0);
  assert.equal(pushes, 81);
  assert.equal(pulls, 1);
});

test('Yetki kaybından sonra yalnızca bekleyen işlemler ve çözülmemiş değişiklikler yeniden eşleştirilir', async () => {
  const env = runtime(), store = env.load('mobile/src/store');
  let state = { ...store.emptyState(), token: 'old', cursor: 9, syncSchema: 8 };
  for (const id of ['done', 'conflict', 'pending']) state = store.enqueue(state, mutation('tasks', id, task));
  await store.saveState(state);
  await assert.rejects(store.synchronize(state, async (_, path, options) => {
    const { id } = JSON.parse(options.body);
    if (id === 'pending') throw Object.assign(Error('401'), { status: 401 });
    return { conflict: id === 'conflict', record: state.records.find(row => row.id === id) };
  }), store.isAuthRevokedError);
  await store.saveState(store.revokedState(await store.readState()));
  const saved = await runtime(env.database).load('mobile/src/store').readState();
  assert.equal(saved.token, null);
  assert.equal(saved.cursor, 0);
  assert.equal(saved.records.some(row => row.id === 'done'), false);
  assert.equal(saved.conflicts[0].mutation.id, 'conflict');
  assert.equal(saved.queue[0].mutationId, state.queue[2].mutationId);
  const sent = [];
  const result = await store.synchronize({ ...saved, token: 'new' }, async (_, path, options) => {
    if (path !== 'mutations') return { records: [], cursor: 10, more: false };
    sent.push(JSON.parse(options.body).id);
    return { record: state.records[2] };
  });
  assert.deepEqual(sent, ['pending']);
  assert.equal(result.conflicts.length, 1);
});
test('study programs survive offline creation, queued edits, restart and a schema-3 upgrade without creating tasks',async()=>{
 const env=runtime(),store=env.load('mobile/src/store'),program={id:'program',name:'Derslerim',startDate:'2026-10-05',endDate:null,timezone:'Europe/Istanbul',active:true,updatedAt:1,sessions:[{id:'block',subject:'Matematik',topic:'Türev',weekdays:[1,3],time:'19:00',minutes:50}]};
 let state={...store.emptyState(),token:'paired',syncSchema:3,cursor:90};state=store.enqueue(state,mutation('studyPrograms',program.id,program));state=store.enqueue(state,mutation('studyPrograms',program.id,{...program,name:'Güncel program'},1));await store.saveState(state);
 const saved=await store.readState();assert.equal(saved.queue.length,2);assert.equal(saved.token,'paired');assert.equal(saved.records.some(r=>r.kind==='tasks'),false);
 const calls=[],records=[];const synced=await store.synchronize(saved,async(_state,path,options)=>{calls.push(path);if(path==='mutations'){const m=JSON.parse(options.body),record={kind:m.kind,id:m.id,version:m.baseVersion+1,data:m.data,deleted:m.deleted,updatedAt:1};records.splice(0,records.length,record);return{record};}return{records,cursor:2,more:false};});
 assert.equal(synced.syncSchema,8);assert.ok(calls.includes('sync?cursor=0'));assert.equal(synced.queue.length,0);assert.equal(synced.records[0].data.name,'Güncel program');assert.equal(synced.records[0].data.sessions.length,1);assert.equal(synced.token,'paired');
});
test('schema upgrade preserves offline linked tasks, checklists, project next step and note attachment references',async()=>{
  const env=runtime(),store=env.load('mobile/src/store');
  let state={...store.emptyState(),token:'existing-pairing',cursor:900,syncSchema:2};
  const project={name:'ACKDeck',description:'Ürün',nextStep:'Telefon testi',workspaceId:'w',inboxIds:['i']};
  state=store.enqueue(state,mutation('projects','p',project));
  state=store.enqueue(state,mutation('tasks','t',{...task,projectId:'p',checklist:[{id:'step',text:'Test',completed:false}],reminderLeadMinutes:60}));
  state=store.enqueue(state,mutation('notes','n',{title:'Ses',content:'Özet',updatedAt:1,projectId:'p',attachments:[{id:'i',name:'Ses.ogg',mime:'audio/ogg',size:100}]}));
  await store.saveState(state);
  const reopened=await runtime(env.database).load('mobile/src/store').readState();assert.equal(reopened.token,'existing-pairing');assert.equal(reopened.queue.length,3);
  const calls=[],records=[];
  const synced=await store.synchronize(reopened,async(_state,path,options)=>{calls.push(path);if(path==='mutations'){const m=JSON.parse(options.body),record={kind:m.kind,id:m.id,data:m.data,version:m.baseVersion+1,deleted:m.deleted,updatedAt:1};records.push(record);return{record};}return{records,cursor:3,more:false};});
  assert.ok(calls.includes('sync?cursor=0'));assert.equal(synced.syncSchema,8);assert.equal(synced.queue.length,0);assert.equal(synced.records.find(r=>r.id==='p').data.nextStep,'Telefon testi');assert.equal(synced.records.find(r=>r.id==='t').data.checklist[0].id,'step');assert.equal(synced.records.find(r=>r.id==='n').data.attachments[0].id,'i');
  const deleted=store.enqueue(synced,{...mutation('projects','p',null,1),deleted:true});await store.saveState(deleted);assert.equal((await store.readState()).records.find(r=>r.id==='p').deleted,true);assert.equal((await store.readState()).records.find(r=>r.id==='t').data.projectId,'p');
});
test('custom phone task order survives offline capture and restart without changing record data',async()=>{
  const env=runtime(),store=env.load('mobile/src/store');let state=store.emptyState();
  state=store.enqueue(state,mutation('tasks','a',task));state=store.enqueue(state,mutation('tasks','b',{...task,text:'B'}));
  state={...state,taskOrder:['b','a']};await store.saveState(state);
  const restored=await runtime(env.database).load('mobile/src/store').readState();assert.deepEqual(Array.from(restored.taskOrder),['b','a']);
  const next=store.enqueue(restored,mutation('tasks','c',{...task,text:'C'}));assert.deepEqual(Array.from(next.taskOrder),['b','a']);assert.equal(next.records.find(r=>r.id==='a').data.text,task.text);
});
test('recurring completion and subscription metadata survive offline restart, deletion and undo queue',async()=>{
  const env=runtime(),store=env.load('mobile/src/store'),rec=env.load('shared/recurrence');
  const rule={frequency:'weekly',interval:1,weekdays:[1,3,5],dayOfMonth:15,start:'2026-10-05',time:'20:00',timezone:'Europe/Istanbul',endDate:null,count:null};
  const due=rec.zonedAt('2026-10-07','20:00',rule.timezone);
  let state={...store.emptyState(),token:'paired'};const original={...task,text:'Vitamin',dueDate:'2026-10-07',dueTime:'20:00',dueAt:due,timezone:rule.timezone,recurrence:rule,occurrenceAt:due,reminder:true};
  state=store.enqueue(state,mutation('tasks','r',original));state=store.enqueue(state,mutation('tasks','r',rec.completeOccurrence(original,due)));
  const sub={id:'s',name:'YouTube',category:'Video',amount:120,currency:'TRY',cycle:'monthly',periodDays:30,nextPayment:'2026-10-08',autoRenew:true,status:'active',website:'',note:'',icon:'',reminderDays:3,timezone:rule.timezone,createdAt:1,updatedAt:1};
  state=store.enqueue(state,mutation('subscriptions','s',sub));await store.saveState(state);
  const restored=await runtime(env.database).load('mobile/src/store').readState();assert.equal(restored.records.find(r=>r.id==='r').data.dueDate,'2026-10-09');assert.equal(restored.records.find(r=>r.id==='r').data.completed,false);assert.equal(restored.records.find(r=>r.id==='s').data.reminderDays,3);
  state=store.enqueue(restored,{...mutation('subscriptions','s',null),deleted:true});state=store.enqueue(state,mutation('subscriptions','s',sub));assert.deepEqual(Array.from(state.queue.filter(r=>r.kind==='subscriptions').map(r=>r.baseVersion)),[0,1,2]);
  await store.saveState(state);await assert.rejects(store.synchronize(state,async()=>{throw Error('Offline');}));assert.equal((await store.readState()).queue.length,5);
});
test('mobile hierarchy, safe areas, keyboard viewport, labels and bounded forms use shared controls',()=>{
  const ui=readFileSync(new URL('../src/MobileApp.tsx',import.meta.url),'utf8'),css=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
  const nav=readFileSync(new URL('../src/MobileNav.tsx',import.meta.url),'utf8');
  assert.match(nav,/id: "today", label: "Plan"/);assert.match(nav,/id: "routine", label: "Rutin"/);assert.match(nav,/id: "sports", label: "Spor"/);assert.match(nav,/id: "notes", label: "Notlar"/);assert.match(nav,/id: "focus", label: "Pomodoro"/);assert.match(nav,/id: "subscriptions", label: "Abonelikler"/);assert.match(nav,/id: "media", label: "Koleksiyon"/);assert.match(nav,/id: "ai", label: "ACK AI"/);assert.match(ui,/<MobileNav/);assert.match(ui,/inert=\{!!form \|\| !!subscriptionDraft\}/);assert.match(ui,/page==="notes"/);assert.match(ui,/RecurrenceFields/);assert.match(ui,/SubscriptionForm/);assert.match(ui,/visualViewport\?\.height/);assert.match(ui,/event.key!=="Tab"/);assert.match(css,/safe-area-inset-top/);assert.match(css,/safe-area-inset-bottom/);assert.match(css,/repeat\(3,\s*minmax\(0,\s*1fr\)\)/);assert.match(css,/min-height:44px/);assert.match(css,/body:has\(\.editor\) nav/);
});
test('a completed attendance sync cannot clear a newer same-day edit',()=>{
 const attendanceSync=runtime().load('mobile/src/attendanceSync');
 assert.equal(attendanceSync.canClearPendingAttendance(4,4),true);
 assert.equal(attendanceSync.canClearPendingAttendance(4,5),false);
});
test('offline task/note queue and visible data survive a PWA restart',async()=>{
  const env=runtime(),store=env.load('mobile/src/store');let state=store.emptyState();state.token='test-mobile-token';state=store.enqueue(state,mutation('tasks','t',task));state=store.enqueue(state,mutation('notes','n',{title:'Not',content:'FAT32 kullan',updatedAt:1}));await store.saveState(state);
  const reopened=await runtime(env.database).load('mobile/src/store').readState();assert.equal(reopened.queue.length,2);assert.equal(reopened.records.find(row=>row.id==='t').data.text,'SD kart al');
});
test('reconnect drains an idempotent offline mutation and pulls cloud completion/tombstones',async()=>{
  const store=runtime().load('mobile/src/store');let state={...store.emptyState(),token:'paired'};state=store.enqueue(state,mutation('tasks','t',task));const writes=[],calls=[];
  const result=await store.synchronize(state,async(_state,path,options)=>{calls.push(path);if(path==='mutations'){const data=JSON.parse(options.body);return{record:{kind:data.kind,id:data.id,version:1,data:data.data,deleted:false,updatedAt:1}};}return{records:[{kind:'tasks',id:'t',version:2,data:{...task,completed:true},deleted:false,updatedAt:2},{kind:'notes',id:'removed',version:2,data:null,deleted:true,updatedAt:2}],cursor:2,more:false};},async value=>writes.push(structuredClone(value)));
  assert.equal(result.queue.length,0);assert.equal(result.records.find(row=>row.id==='t').data.completed,true);assert.equal(result.records.find(row=>row.id==='removed').deleted,true);assert.ok(writes.length>=2);assert.equal(calls.filter(path=>path==='mutations').length,1);
});
test('parallel edits retain local and server versions rather than losing text',async()=>{
  const store=runtime().load('mobile/src/store');let state={...store.emptyState(),token:'paired',records:[{kind:'notes',id:'n',version:1,data:{title:'Original',content:'A',updatedAt:1},deleted:false,updatedAt:1}]};state=store.enqueue(state,mutation('notes','n',{title:'Local',content:'B',updatedAt:2},1));
  const server={kind:'notes',id:'n',version:2,data:{title:'Remote',content:'C',updatedAt:3},deleted:false,updatedAt:3};const result=await store.synchronize(state,async(_state,path)=>path==='mutations'?{conflict:true,record:server}:{records:[server],cursor:2,more:false},async()=>{});
  assert.equal(result.records[0].data.content,'B');assert.equal(result.conflicts[0].server.data.content,'C');assert.equal(result.queue.length,0);
});
test('offline edits on different lines of the same note merge automatically without conflict',async()=>{
  const store=runtime().load('mobile/src/store');
  let state={...store.emptyState(),token:'paired',records:[{kind:'notes',id:'n-merge',version:1,data:{title:'Ortak Not',content:'Satır 1\nSatır 2\nSatır 3',updatedAt:1},deleted:false,updatedAt:1}]};
  state=store.enqueue(state,mutation('notes','n-merge',{title:'Ortak Not',content:'Satır 1 (Mobil)\nSatır 2\nSatır 3',updatedAt:2},1));
  const server={kind:'notes',id:'n-merge',version:2,data:{title:'Ortak Not',content:'Satır 1\nSatır 2\nSatır 3 (PC)',updatedAt:3},deleted:false,updatedAt:3};
  let pushedMerged=null;
  const result=await store.synchronize(state,async(_state,path,options)=>{
    if(path==='mutations'){
      const body=JSON.parse(options.body);
      if(body.baseVersion===1)return{conflict:true,record:server};
      pushedMerged=body.data;
      return{record:{kind:'notes',id:'n-merge',version:3,data:body.data,deleted:false,updatedAt:4}};
    }
    return{records:[{kind:'notes',id:'n-merge',version:3,data:pushedMerged,deleted:false,updatedAt:4}],cursor:3,more:false};
  },async()=>{});
  assert.equal(result.conflicts.length,0);
  assert.equal(result.records[0].data.content,'Satır 1 (Mobil)\nSatır 2\nSatır 3 (PC)');
});
test('failed sync preserves a durable retry queue and chained edits use sequential versions',async()=>{
  const store=runtime().load('mobile/src/store');let state={...store.emptyState(),token:'paired'};state=store.enqueue(state,mutation('tasks','t',task));state=store.enqueue(state,mutation('tasks','t',{...task,text:'Updated'}));assert.deepEqual([...state.queue.map(row=>row.baseVersion)],[0,1]);await store.saveState(state);
  await assert.rejects(store.synchronize(state,async()=>{throw new Error('offline');}));assert.equal((await store.readState()).queue.length,2);
});
test('manifest, production service worker, privacy and notification click routing are local-safe',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));assert.equal(manifest.name,'ACKDeck');assert.equal(manifest.short_name,'ACKDeck');assert.equal(manifest.display,'standalone');
  const worker=readFileSync(new URL('../dist/sw.js',import.meta.url),'utf8');assert.match(worker,/\/assets\/index-/);assert.match(worker,/pathname.startsWith\('\/api\/'\)/);assert.match(worker,/notificationclick/);assert.doesNotMatch(worker,/__ACK_PRECACHE__/);
  const push=readFileSync(new URL('../src/push.ts',import.meta.url),'utf8');assert.ok(push.indexOf('Notification.requestPermission()')<push.indexOf('const status = await api'));assert.match(push,/Ana Ekranınıza/);
  const main=readFileSync(new URL('../src/MobileApp.tsx',import.meta.url),'utf8');assert.doesNotMatch(main,/getUserMedia|MediaRecorder|MobileSendView/);assert.doesNotMatch(main,/speechRecognition|read_file|execute_command/);
});

test('mobileSecurity loads biometric config cleanly without requiring legacy autoPromptBiometrics toggle', () => {
  const store = new Map();
  const ls = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  const exports = {};
  const secSrc = readFileSync(new URL('../src/mobileSecurity.ts', import.meta.url), 'utf8');
  runInNewContext(
    ts.transpileModule(secSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, localStorage: ls, crypto, TextEncoder, btoa, atob, Uint8Array, window: { localStorage: ls }, navigator: {} },
  );
  store.set('ack-deck.mobile-security.v1', JSON.stringify({ enabled: true, salt: 'def', passcodeHash: 'abc', pinLength: 8, biometricsEnabled: true, autoLockTimeoutSeconds: 60 }));
  const loaded = exports.loadSecurityConfig();
  assert.equal(loaded.enabled, true);
  assert.equal(loaded.biometricsEnabled, true);
  assert.equal(loaded.pinLength, 8);
});

test('mobile monthly prayer modal styles and per-date queued sync handler are wired', () => {
  const mainTsx = readFileSync(new URL('../src/MobileApp.tsx', import.meta.url), 'utf8');
  assert.match(mainTsx, /import\s+["']\.\/styles\/prayer-month\.css["']/);

  const prayerCard = readFileSync(new URL('../src/MobilePrayerCard.tsx', import.meta.url), 'utf8');
  assert.match(prayerCard, /mobile-date-modal-trigger/);
  assert.match(prayerCard, /<PrayerMonthModal/);
  assert.match(prayerCard, /commitLogWithRetry/);
  assert.match(prayerCard, /writeQueueRef/);
  assert.doesNotMatch(prayerCard, /currentRow\?\.version/);
});

function mountMobileAiChat({ apiImpl }) {
  const exports = {};
  const states = [];
  const refs = [];
  const effectsRun = [];
  let stateIdx = 0;
  let refIdx = 0;
  let effectIdx = 0;
  let fakeNow = 1_700_000_000_000;
  const startNow = fakeNow;
  const storageMap = new Map();
  const errors = [];
  const notices = [];
  let sendDoneResolve = null;

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [fakeNow]));
    }
    static now() {
      return fakeNow;
    }
  }

  const hooks = {
    useState(initial) {
      const slot = stateIdx++;
      if (!(slot in states)) {
        states[slot] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next) => {
        const prev = states[slot];
        states[slot] = typeof next === 'function' ? next(prev) : next;
        if (prev === true && states[slot] === false && sendDoneResolve) {
          const r = sendDoneResolve;
          sendDoneResolve = null;
          r();
        }
      };
      return [states[slot], setter];
    },
    useRef(initial) {
      const slot = refIdx++;
      if (!(slot in refs)) refs[slot] = { current: initial };
      return refs[slot];
    },
    useEffect(fn, deps) {
      const slot = effectIdx++;
      const prev = effectsRun[slot];
      const changed = !prev || !deps || deps.some((d, i) => d !== prev[i]);
      if (changed) {
        effectsRun[slot] = deps;
        fn();
      }
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot();
    },
  };

  const h = (type, props, ...children) => ({ type, props: props ?? {}, children });
  const transpile = (relPath) =>
    ts.transpileModule(readFileSync(new URL(relPath, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: 'h', jsxFragmentFactory: 'fragment' },
    }).outputText;

  const storeMock = {
    api: apiImpl,
    json: (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  };

  const sandboxGlobals = {
    h,
    fragment: 'fragment',
    Date: FakeDate,
    setTimeout: (fn, delay = 0) => {
      fakeNow += delay;
      return setImmediate(fn);
    },
    localStorage: {
      getItem: (k) => storageMap.get(k) ?? null,
      setItem: (k, v) => storageMap.set(k, v),
    },
    navigator: { onLine: true },
    window: { confirm: () => true, addEventListener: () => {}, removeEventListener: () => {} },
    document: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
    crypto: globalThis.crypto,
    Promise,
    Error,
    encodeURIComponent,
  };

  const aiClientExports = {};
  runInNewContext(transpile('../src/mobileAiClient.ts'), {
    ...sandboxGlobals,
    exports: aiClientExports,
    require: (id) => {
      if (id.startsWith('../../shared/')) return runtime().load(id.slice(6));
      if (id === './store') return storeMock;

      throw new Error('Unexpected import in mobileAiClient: ' + id);
    },
  });

  const mdExports = {};
  runInNewContext(transpile('../src/MobileMarkdown.tsx'), {
    ...sandboxGlobals,
    exports: mdExports,
    require: (id) => {
      if (id === 'react') return hooks;
      throw new Error('Unexpected import in MobileMarkdown: ' + id);
    },
  });

  let wasSending = false;
  aiClientExports.subscribeMobileAi(() => {
    const curSending = aiClientExports.getMobileAiSnapshot().sending;
    if (wasSending && !curSending && sendDoneResolve) {
      const r = sendDoneResolve;
      sendDoneResolve = null;
      r();
    }
    wasSending = curSending;
  });

  runInNewContext(transpile('../src/MobileAiChat.tsx'), {
    ...sandboxGlobals,
    exports,
    require: (id) => {
      if (id === 'react') return hooks;
      if (id === './store') return storeMock;
      if (id === '../../shared/aiChatSources' || id === '../../shared/aiQuotaStore') return runtime().load(id.slice(6));
      if (id === './mobileAiClient') return aiClientExports;
      if (id === './MobileMarkdown') return mdExports;
      if (id === './MobileAiHistoryDrawer') return { MobileAiHistoryDrawer: () => null };
      if (id === '../../shared/ConfirmDialog') return { ConfirmDialog: () => null };
      throw new Error('Unexpected import: ' + id);
    },
  });

  const render = () => {
    stateIdx = 0;
    refIdx = 0;
    effectIdx = 0;
    return exports.MobileAiChat({
      state: { token: 'test-phone-token', name: 'iPhone', cursor: 0, records: [], queue: [], conflicts: [] },
      online: true,
      onNotice: (m) => notices.push(m),
      onError: (m) => errors.push(m),
    });
  };

  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== 'object') return acc;
    if (pred(node)) acc.push(node);
    for (const child of node.children?.flat(Infinity) ?? []) findAll(child, pred, acc);
    return acc;
  };

  const sendViaStarter = async (modelChoice = 'fast') => {
    let tree = render();
    await new Promise((r) => setImmediate(r));
    if (modelChoice === 'powerful') {
      const sel = findAll(tree, (n) => n.type === 'select')[0];
      sel.props.onChange({ target: { value: 'powerful' } });
      tree = render();
    }
    const starter = findAll(tree, (n) => n.props?.className === 'mobile-ai-starter-chip')[0];
    const donePromise = new Promise((resolve) => { sendDoneResolve = resolve; });
    starter.props.onClick();
    await donePromise;
    return { tree: render(), elapsedMs: fakeNow - startNow };
  };

  return { render, sendViaStarter, findAll, MobileMarkdown: mdExports.MobileMarkdown, waitForSendDone: () => new Promise((r) => { sendDoneResolve = r; }), errors, notices, storageMap, getElapsed: () => fakeNow - startNow };
}

function createLockTestEnv({ biometricsAvailable = false, authResult = false } = {}) {
  const localMap = new Map();
  const sessionMap = new Map();
  const listeners = new Map();
  let bioCalls = 0;
  let nextTimerId = 1;
  const timers = new Map();

  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const fakeWindow = {
    location: { hostname: 'ackdeck.test', reload: () => {} },
    localStorage: {
      getItem: (k) => localMap.get(k) ?? null,
      setItem: (k, v) => localMap.set(k, String(v)),
      removeItem: (k) => localMap.delete(k),
    },
    sessionStorage: {
      getItem: (k) => sessionMap.get(k) ?? null,
      setItem: (k, v) => sessionMap.set(k, String(v)),
      removeItem: (k) => sessionMap.delete(k),
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev) => {
      for (const fn of [...(listeners.get(ev.type) ?? [])]) fn(ev);
      return true;
    },
    PublicKeyCredential: biometricsAvailable
      ? { isUserVerifyingPlatformAuthenticatorAvailable: async () => true }
      : undefined,
    confirm: () => true,
  };

  const fakeNavigator = {
    credentials: {
      get: async () => {
        bioCalls += 1;
        return authResult ? { id: 'cred-1' } : null;
      },
      create: async () => ({ rawId: new Uint8Array([1, 2, 3, 4]).buffer }),
    },
  };

  const fakeSetTimeout = (fn, ms = 0) => {
    const id = nextTimerId++;
    const handle = globalThis.setTimeout(() => {
      timers.delete(id);
      fn();
    }, Math.min(ms, 20));
    timers.set(id, handle);
    return id;
  };
  const fakeClearTimeout = (id) => {
    const handle = timers.get(id);
    if (handle) {
      globalThis.clearTimeout(handle);
      timers.delete(id);
    }
  };

  const secExports = {};
  const secSource = readFileSync(new URL('../src/mobileSecurity.ts', import.meta.url), 'utf8');
  const secCompiled = ts.transpileModule(secSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const baseCtx = {
    exports: secExports,
    window: fakeWindow,
    localStorage: fakeWindow.localStorage,
    sessionStorage: fakeWindow.sessionStorage,
    PublicKeyCredential: fakeWindow.PublicKeyCredential,
    navigator: fakeNavigator,
    document: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
    Event: FakeEvent,
    CustomEvent: FakeEvent,
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    Date,
    Promise,
    Error,
    Number,
    String,
    Boolean,
    console,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };

  runInNewContext(secCompiled, baseCtx);

  const lockExports = {};
  const lockSource = readFileSync(new URL('../src/MobileLockScreen.tsx', import.meta.url), 'utf8');
  const lockCompiled = ts.transpileModule(lockSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'h',
      jsxFragmentFactory: 'fragment',
    },
  }).outputText;

  let states = [];
  let refs = [];
  let callbacks = [];
  let effectsRun = [];
  let cleanups = [];
  let stateIdx = 0;
  let refIdx = 0;
  let cbIdx = 0;
  let effectIdx = 0;

  const hooks = {
    useState(initial) {
      const slot = stateIdx++;
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
      const setter = (next) => {
        states[slot] = typeof next === 'function' ? next(states[slot]) : next;
      };
      return [states[slot], setter];
    },
    useRef(initial) {
      const slot = refIdx++;
      if (!(slot in refs)) refs[slot] = { current: initial };
      return refs[slot];
    },
    useCallback(fn, deps) {
      const slot = cbIdx++;
      const prev = callbacks[slot];
      if (!prev || !deps || deps.some((d, i) => d !== prev.deps[i])) {
        callbacks[slot] = { fn, deps };
      }
      return callbacks[slot].fn;
    },
    useEffect(fn, deps) {
      const slot = effectIdx++;
      const prev = effectsRun[slot];
      const changed = !prev || !deps || deps.some((d, i) => d !== prev[i]);
      if (changed) {
        if (typeof cleanups[slot] === 'function') cleanups[slot]();
        effectsRun[slot] = deps;
        cleanups[slot] = fn();
      }
    },
    useId() {
      return ':lock-title:';
    },
  };

  const h = (type, props, ...children) => ({ type, props: props ?? {}, children });

  runInNewContext(lockCompiled, {
    ...baseCtx,
    exports: lockExports,
    h,
    fragment: 'fragment',
    require: (id) => {
      if (id === 'react') return hooks;
      if (id === './mobileSecurity') return secExports;
      if (id === './haptics') return { hapticLight: () => {}, hapticSuccess: () => {}, hapticWarning: () => {} };
      if (id === './store') return { emptyState: () => ({}), saveState: async () => {} };
      throw new Error('Unexpected import in MobileLockScreen: ' + id);
    },
  });

  const mount = (onUnlock = () => {}) => {
    states = [];
    refs = [];
    callbacks = [];
    effectsRun = [];
    cleanups = [];
    const render = () => {
      stateIdx = 0;
      refIdx = 0;
      cbIdx = 0;
      effectIdx = 0;
      return lockExports.MobileLockScreen({ onUnlock });
    };
    const unmount = () => {
      for (const fn of cleanups) {
        if (typeof fn === 'function') fn();
      }
      cleanups = [];
    };
    return { render, unmount };
  };

  return { sec: secExports, localMap, sessionMap, mount, getBioCalls: () => bioCalls };
}

function findNodes(node, pred, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (pred(node)) acc.push(node);
  for (const child of node.children?.flat(Infinity) ?? []) findNodes(child, pred, acc);
  return acc;
}

function nodeText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  return nodeText(node.children ?? []);
}

test('mobileSecurity persists pinLength for 4-12 digit PINs, clears on disable, and heals legacy configs on unlock', async () => {
  const { sec, localMap } = createLockTestEnv();

  await sec.setSecurityPasscode('12345678');
  assert.equal(sec.loadSecurityConfig().pinLength, 8);

  await sec.setSecurityPasscode('123456789012');
  assert.equal(sec.loadSecurityConfig().pinLength, 12);

  await assert.rejects(sec.setSecurityPasscode('123'));
  await assert.rejects(sec.setSecurityPasscode('1234567890123'));
  await assert.rejects(sec.setSecurityPasscode('abcd1234'));

  sec.disableSecurity();
  assert.equal(sec.loadSecurityConfig().pinLength, undefined);

  // Legacy PBKDF2 config without pinLength should heal to pinLength === 8 on successful verification
  const legacySalt = 'legacySalt123';
  const legacyHash = await sec.hashPasscode('12345678', legacySalt);
  localMap.set(
    'ack-deck.mobile-security.v1',
    JSON.stringify({
      enabled: true,
      salt: legacySalt,
      passcodeHash: legacyHash,
      biometricsEnabled: false,
      autoLockTimeoutSeconds: 0,
    })
  );
  assert.equal(sec.loadSecurityConfig().pinLength, undefined);
  assert.equal(await sec.verifySecurityPasscode('123456'), false);
  assert.equal(sec.loadSecurityConfig().pinLength, undefined);
  assert.equal(await sec.verifySecurityPasscode('12345678'), true);
  assert.equal(sec.loadSecurityConfig().pinLength, 8);

  // Invalid persisted pinLength values are ignored safely
  localMap.set(
    'ack-deck.mobile-security.v1',
    JSON.stringify({
      enabled: true,
      salt: legacySalt,
      passcodeHash: legacyHash,
      biometricsEnabled: false,
      autoLockTimeoutSeconds: 0,
      pinLength: 99,
    })
  );
  assert.equal(sec.loadSecurityConfig().pinLength, undefined);

  // Legacy single-round SHA-256 config without pinLength upgrades hash to PBKDF2 AND repairs pinLength
  const shaSalt = 'shaSalt456';
  const shaDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${shaSalt}:1234567890`));
  const shaHex = Array.from(new Uint8Array(shaDigest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  localMap.set(
    'ack-deck.mobile-security.v1',
    JSON.stringify({
      enabled: true,
      salt: shaSalt,
      passcodeHash: shaHex,
      biometricsEnabled: false,
      autoLockTimeoutSeconds: 0,
    })
  );
  assert.equal(await sec.verifySecurityPasscode('1234567890'), true);
  const upgraded = sec.loadSecurityConfig();
  assert.equal(upgraded.pinLength, 10);
  assert.match(upgraded.passcodeHash, /^pbkdf2\$/);
});

test('MobileLockScreen supports 8 and 12 digit PINs, compact dots, explicit Onayla confirm, legacy unlock, and single-prompt Face ID', async () => {
  const css = readFileSync(new URL('../src/styles/mobile-lock.css', import.meta.url), 'utf8');
  assert.match(css, /\.lock-dots-display\.is-compact/);
  assert.match(css, /\.lock-confirm-btn/);

  const lockSrc = readFileSync(new URL('../src/MobileLockScreen.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(lockSrc, /pin\.length\s*>=\s*8/);
  assert.doesNotMatch(lockSrc, /nextPin\.length\s*>=\s*6/);
  assert.match(lockSrc, /globalBiometricsPrompted\s*=\s*true/);

  // 1. Known 8-digit PIN does not fail at 6 and unlocks on 8th digit
  {
    const env = createLockTestEnv();
    await env.sec.setSecurityPasscode('12345678');
    env.sec.lockSecurity();
    let unlocked = 0;
    const { render, unmount } = env.mount(() => {
      unlocked += 1;
    });

    let tree = render();
    const hasClass = (node, cls) => String(node.props?.className ?? '').split(/\s+/).includes(cls);
    const dotsWrap = findNodes(tree, (n) => hasClass(n, 'lock-dots-display'))[0];
    assert.ok(hasClass(dotsWrap, 'is-compact'));
    assert.equal(findNodes(dotsWrap, (n) => hasClass(n, 'lock-dot')).length, 8);
    assert.equal(findNodes(tree, (n) => hasClass(n, 'lock-status-slot')).length, 1);
    assert.equal(findNodes(tree, (n) => hasClass(n, 'lock-confirm-btn')).length, 0);

    const clickDigit = (d) => {
      const btn = findNodes(tree, (n) => n.type === 'button' && hasClass(n, 'lock-key') && nodeText(n) === d)[0];
      btn.props.onClick();
      tree = render();
    };

    for (const d of ['1', '2', '3', '4', '5', '6']) {
      clickDigit(d);
    }
    await new Promise((r) => setTimeout(r, 80));
    tree = render();
    assert.equal(unlocked, 0);
    assert.equal(findNodes(tree, (n) => n.props?.className === 'lock-error-text').length, 0);

    clickDigit('7');
    clickDigit('8');
    for (let i = 0; i < 10 && unlocked === 0; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(unlocked, 1);
    unmount();
  }

  // 2. Known 12-digit PIN renders 12 dots and unlocks on 12th digit
  {
    const env = createLockTestEnv();
    await env.sec.setSecurityPasscode('123456789012');
    env.sec.lockSecurity();
    let unlocked = 0;
    const { render, unmount } = env.mount(() => {
      unlocked += 1;
    });
    let tree = render();
    const hasClass = (node, cls) => String(node.props?.className ?? '').split(/\s+/).includes(cls);
    assert.equal(findNodes(tree, (n) => hasClass(n, 'lock-dot')).length, 12);

    for (const d of '123456789012') {
      const btn = findNodes(tree, (n) => n.type === 'button' && hasClass(n, 'lock-key') && nodeText(n) === d)[0];
      btn.props.onClick();
      tree = render();
    }
    for (let i = 0; i < 10 && unlocked === 0; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(unlocked, 1);
    unmount();
  }

  // 3. Legacy unknown-length 8-digit PIN typed fast unlocks without error and heals pinLength
  {
    const env = createLockTestEnv();
    const salt = 'fastSalt';
    const hash = await env.sec.hashPasscode('12345678', salt);
    env.localMap.set(
      'ack-deck.mobile-security.v1',
      JSON.stringify({ enabled: true, salt, passcodeHash: hash, biometricsEnabled: false, autoLockTimeoutSeconds: 0 })
    );
    let unlocked = 0;
    const { render, unmount } = env.mount(() => {
      unlocked += 1;
    });
    let tree = render();
    const hasClass = (node, cls) => String(node.props?.className ?? '').split(/\s+/).includes(cls);
    for (const d of '12345678') {
      const btn = findNodes(tree, (n) => n.type === 'button' && hasClass(n, 'lock-key') && nodeText(n) === d)[0];
      btn.props.onClick();
      tree = render();
    }
    for (let i = 0; i < 12 && unlocked === 0; i++) await new Promise((r) => setTimeout(r, 25));
    tree = render();
    assert.equal(unlocked, 1);
    assert.equal(env.sec.loadSecurityConfig().pinLength, 8);
    assert.equal(findNodes(tree, (n) => n.props?.className === 'lock-error-text').length, 0);
    unmount();
  }

  // 4. Explicit Onayla works alongside biometricsEnabled & Face ID auto-prompt runs once per lock session
  {
    const env = createLockTestEnv({ biometricsAvailable: true, authResult: false });
    const salt = 'bioSalt';
    const hash = await env.sec.hashPasscode('12345678', salt);
    env.localMap.set(
      'ack-deck.mobile-security.v1',
      JSON.stringify({
        enabled: true,
        salt,
        passcodeHash: hash,
        biometricsEnabled: true,
        biometricsCredentialId: 'AQIDBA',
        autoLockTimeoutSeconds: 0,
      })
    );

    const hasClass = (node, cls) => String(node.props?.className ?? '').split(/\s+/).includes(cls);
    const m1 = env.mount(() => {});
    let tree = m1.render();
    assert.ok(findNodes(tree, (n) => hasClass(n, 'lock-faceid-btn')).length === 1);
    assert.ok(findNodes(tree, (n) => n.props?.['aria-label'] === 'Sil').length === 1);
    assert.ok(findNodes(tree, (n) => hasClass(n, 'lock-confirm-btn')).length === 1);

    // Wait for auto Face ID timer once
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(env.getBioCalls(), 1);
    tree = m1.render();
    // Auto Face ID decline shows calm hint, not a red error
    assert.equal(findNodes(tree, (n) => n.props?.className === 'lock-error-text').length, 0);
    assert.equal(findNodes(tree, (n) => n.props?.className === 'lock-hint-text').length, 1);
    // No duplicate Face ID button inside keypad
    assert.equal(findNodes(tree, (n) => n.props?.['aria-label'] === 'Face ID ile aç').length, 0);
    m1.unmount();

    // Remount before unlock: globalBiometricsPrompted prevents double-prompt
    const m2 = env.mount(() => {});
    tree = m2.render();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(env.getBioCalls(), 1);

    // Wrong 4-digit PIN + explicit Onayla click shows Turkish error
    for (const d of '9999') {
      const btn = findNodes(tree, (n) => n.type === 'button' && hasClass(n, 'lock-key') && nodeText(n) === d)[0];
      btn.props.onClick();
      tree = m2.render();
    }
    const confirmBtn = findNodes(tree, (n) => hasClass(n, 'lock-confirm-btn'))[0];
    confirmBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 80));
    tree = m2.render();
    const errNode = findNodes(tree, (n) => n.props?.className === 'lock-error-text')[0];
    assert.match(nodeText(errNode), /Hatalı şifre/);
    m2.unmount();

    // Re-locking resets globalBiometricsPrompted so next mount prompts once again
    env.sec.lockSecurity();
    const m3 = env.mount(() => {});
    m3.render();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(env.getBioCalls(), 2);
    m3.unmount();
  }

  // 5. Legacy unknown-length wrong 12-digit PIN fails at 12, ignores 13th digit, Delete works, and Onayla works without biometrics
  {
    const env = createLockTestEnv({ biometricsAvailable: false });
    const salt = 'twelveSalt';
    const hash = await env.sec.hashPasscode('111122223333', salt);
    env.localMap.set(
      'ack-deck.mobile-security.v1',
      JSON.stringify({ enabled: true, salt, passcodeHash: hash, biometricsEnabled: false, autoLockTimeoutSeconds: 0 })
    );
    const { render, unmount } = env.mount(() => {});
    let tree = render();
    const hasClass = (node, cls) => String(node.props?.className ?? '').split(/\s+/).includes(cls);

    assert.equal(findNodes(tree, (n) => hasClass(n, 'lock-faceid-btn')).length, 0);
    assert.equal(findNodes(tree, (n) => hasClass(n, 'lock-confirm-btn')).length, 1);

    const clickDigit = (d) => {
      const btn = findNodes(tree, (n) => n.type === 'button' && hasClass(n, 'lock-key') && nodeText(n) === d)[0];
      btn.props.onClick();
      tree = render();
    };
    const clickDelete = () => {
      const btn = findNodes(tree, (n) => n.props?.['aria-label'] === 'Sil')[0];
      btn.props.onClick();
      tree = render();
    };

    clickDigit('9');
    clickDigit('8');
    clickDelete();
    assert.equal(findNodes(tree, (n) => hasClass(n, 'is-filled')).length, 1);
    clickDelete();
    assert.equal(findNodes(tree, (n) => hasClass(n, 'is-filled')).length, 0);

    for (const d of '999999999999') clickDigit(d);
    assert.equal(findNodes(tree, (n) => hasClass(n, 'lock-dot')).length, 12);
    // 13th digit should be ignored
    clickDigit('5');
    assert.equal(findNodes(tree, (n) => hasClass(n, 'is-filled')).length, 12);

    let errNode;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((r) => setTimeout(r, 35));
      tree = render();
      errNode = findNodes(tree, (n) => n.props?.className === 'lock-error-text')[0];
      if (errNode && /Hatalı şifre/.test(nodeText(errNode)) && findNodes(tree, (n) => hasClass(n, 'is-filled')).length === 0) break;
    }
    assert.match(nodeText(errNode), /Hatalı şifre/);
    assert.equal(findNodes(tree, (n) => hasClass(n, 'is-filled')).length, 0);
    unmount();
  }

  // 6. Changing PIN preserves existing biometrics & malformed credentialId does not wedge biometricsInFlight
  {
    const env = createLockTestEnv({ biometricsAvailable: true, authResult: true });
    await env.sec.setSecurityPasscode('1234', false);
    env.sec.saveSecurityConfig({
      ...env.sec.loadSecurityConfig(),
      biometricsEnabled: true,
      biometricsCredentialId: 'AQIDBA',
    });
    const updated = await env.sec.setSecurityPasscode('5678');
    assert.equal(updated.biometricsEnabled, true);
    assert.equal(updated.biometricsCredentialId, 'AQIDBA');
    assert.equal(updated.pinLength, 4);
    assert.equal(await env.sec.verifySecurityPasscode('5678'), true);

    const badOk = await env.sec.authenticateBiometrics('%%%not-base64%%%');
    assert.equal(badOk, false);
    const goodOk = await env.sec.authenticateBiometrics('AQIDBA');
    assert.equal(goodOk, true);
  }

  // 7. Manual Face ID failure shows feedback hint, and auto-lock falls back to LAST_ACTIVE_KEY if hidden was missed
  {
    const env = createLockTestEnv({ biometricsAvailable: true, authResult: false });
    await env.sec.setSecurityPasscode('1234', false);
    env.sec.saveSecurityConfig({
      ...env.sec.loadSecurityConfig(),
      biometricsEnabled: true,
      biometricsCredentialId: 'AQIDBA',
      autoLockTimeoutSeconds: 60,
    });
    env.sec.lockSecurity();

    const { render, unmount } = env.mount();
    let tree = render();
    await new Promise((r) => setTimeout(r, 100));
    tree = render();
    const faceIdBtn = findNodes(tree, (n) => n.props?.className === 'lock-faceid-btn')[0];
    assert.ok(faceIdBtn, 'Expected Face ID button');
    faceIdBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 25));
    tree = render();
    const hintNode = findNodes(tree, (n) => n.props?.className === 'lock-hint-text')[0];
    assert.match(nodeText(hintNode), /Face ID doğrulanamadı/);
    unmount();
  }

  // 8. Lockout interval, non-hanging SW reset, modal lock cleanup, and iOS scroll lock guards
  {
    const lockSrc = readFileSync(new URL('../src/MobileLockScreen.tsx', import.meta.url), 'utf8');
    const secSrc = readFileSync(new URL('../src/mobileSecurity.ts', import.meta.url), 'utf8');
    const appSrc = readFileSync(new URL('../src/MobileApp.tsx', import.meta.url), 'utf8');
    const entrySrc = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
    const cssSrc = readFileSync(new URL('../src/styles/mobile-lock.css', import.meta.url), 'utf8');
    assert.match(lockSrc, /setInterval\(syncLockout,\s*500\)/);
    assert.doesNotMatch(lockSrc, /serviceWorker\?\.ready/);
    assert.match(lockSrc, /serviceWorker\?\.getRegistration/);
    assert.match(secSrc, /addEventListener\("pagehide",\s*recordBackgrounded\)/);
    assert.match(appSrc, /\[!!form,\s*!!subscriptionDraft,\s*isLocked\]/);
    assert.match(entrySrc, /lazy\(loadMobileApp\)/);
    assert.match(entrySrc, /prefetchState\(\)/);
    assert.match(cssSrc, /html:has\(\.mobile-lock-overlay\)/);
  }
});

test('mobile CSS and TSX preserve light-theme semantic tokens, keep iOS 16px input zoom guard, and avoid deprecated tokens in TSX', () => {
  const stylesDir = new URL('../src/styles/', import.meta.url);
  const tokensCss = readFileSync(new URL('../../shared/tokens.css', import.meta.url), 'utf8');
  const mobileCss = [
    readFileSync(new URL('../src/style.css', import.meta.url), 'utf8'),
    ...readdirSync(stylesDir)
      .filter((f) => f.endsWith('.css'))
      .map((f) => readFileSync(new URL(f, stylesDir), 'utf8')),
  ].join('\n');
  const allCss = tokensCss + '\n' + mobileCss;

  assert.match(allCss, /:root\[data-theme="light"\][\s\S]*--app-success:/);
  assert.match(allCss, /:root\[data-theme="light"\][\s\S]*--app-warning:/);
  assert.match(allCss, /:root\[data-theme="light"\][\s\S]*--app-danger:/);
  assert.match(mobileCss, /font-size:\s*16px\s*!important/);

  const forbiddenInline = [
    /color:\s*["']#(fff|ffffff|f8fafc|f1f5f9|e2e8f0|e0e7ff|94a3b8|93c5fd|f87171|fca5a5|4ade80|34d399|c084fc|fbbf24|38bdf8|60a5fa)["']/i,
    /background:\s*["']rgba\(\s*0,\s*0,\s*0,\s*0\.25\s*\)["']/,
    /rgba\(\s*255,\s*255,\s*255,\s*0\.0[2-8]/,
    /--app-text-muted/,
  ];
  const srcDir = new URL('../src/', import.meta.url);
  for (const file of readdirSync(srcDir).filter((f) => f.endsWith('.tsx'))) {
    const src = readFileSync(new URL(file, srcDir), 'utf8');
    for (const pattern of forbiddenInline) {
      assert.doesNotMatch(src, pattern, `${file} contains light-theme-breaking pattern ${pattern}`);
    }
  }
});

test('MobileAiChat checks ai/status and ai/threads without phone-side ai/key calls and renders setup hint when unconfigured', async () => {
  const calls = [];
  const chat = mountMobileAiChat({
    apiImpl: async (_state, path) => {
      calls.push(path);
      if (path === 'ai/status') return { configured: true };
      if (path === 'ai/threads') return { threads: [] };
      throw new Error('Unexpected call: ' + path);
    },
  });
  chat.render();
  await new Promise((r) => setImmediate(r));
  chat.render();
  assert.deepEqual(calls, ['ai/status', 'ai/threads']);

  // Unconfigured cloud key renders setup hint and never attempts ai/key mutation
  const unconfiguredCalls = [];
  const unconfiguredChat = mountMobileAiChat({
    apiImpl: async (_state, path) => {
      unconfiguredCalls.push(path);
      if (path === 'ai/status') return { configured: false };
      if (path === 'ai/threads') return { threads: [] };
      throw new Error('Unexpected call: ' + path);
    },
  });
  unconfiguredChat.render();
  await new Promise((r) => setImmediate(r));
  const view = unconfiguredChat.render();
  const collectText = (node) => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    return (node.children ?? []).flat(Infinity).map(collectText).join(' ');
  };
  assert.equal(unconfiguredCalls.includes('ai/key'), false);
  assert.match(collectText(view), /Ayarlar › Bağlantılar › ACK AI/);

  // Failed prompt surfaces Tekrar Dene button; retrying sends the same prompt and renders reply via MobileMarkdown
  let chatAttempts = 0;
  const retryChat = mountMobileAiChat({
    apiImpl: async (_state, path) => {
      if (path === 'ai/status') return { configured: true };
      if (path === 'ai/threads') return { threads: [] };
      if (path === 'ai/chat') {
        chatAttempts += 1;
        if (chatAttempts === 1) throw new Error('Geçici ağ hatası');
        return { mode: 'cloud', reply: '**Özet**\n- Birinci madde', modelTier: 'fast', sources: [] };
      }
      return { ok: true };
    },
  });
  const firstRes = await retryChat.sendViaStarter('fast');
  const retryBtn = retryChat.findAll(firstRes.tree, (n) => n.props?.className === 'mobile-ai-retry-btn')[0];
  assert.ok(retryBtn, 'Expected Tekrar Dene button after failed AI request');
  assert.match(collectText(retryBtn), /Tekrar Dene/);

  const retryDone = retryChat.waitForSendDone();
  retryBtn.props.onClick();
  await retryDone;
  const afterRetry = retryChat.render();
  assert.equal(chatAttempts, 2);
  assert.equal(retryChat.findAll(afterRetry, (n) => n.props?.className === 'mobile-ai-retry-bar').length, 0);
  const mdNode = retryChat.findAll(afterRetry, (n) => n.type === retryChat.MobileMarkdown)[0];
  assert.ok(mdNode, 'Expected model reply to render via MobileMarkdown');
  const mdTree = retryChat.MobileMarkdown({ text: mdNode.props.text });
  assert.ok(retryChat.findAll(mdTree, (n) => n.type === 'strong').length >= 1, 'Expected bold Markdown rendering');
  assert.ok(retryChat.findAll(mdTree, (n) => n.type === 'li').length >= 1, 'Expected list Markdown rendering');
});

test('MobileMediaFormModal suppresses initial lookup cleanly under StrictMode', async () => {

  const modalSrc = readFileSync(new URL('../src/MobileMediaModals.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(modalSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'h',
      jsxFragmentFactory: 'fragment',
    },
  }).outputText;

  function mountMobileModal(initialEditor, initialSuppressLookup) {
    const states = [];
    const refs = [];
    const effects = [];
    const cleanups = [];
    const pendingTimers = new Map();
    let timerId = 1;
    let stateIdx = 0;
    let refIdx = 0;
    let effectIdx = 0;
    let currentEditor = initialEditor;
    const lookupCalls = [];

    const hooks = {
      useState(init) {
        const slot = stateIdx++;
        if (!(slot in states)) states[slot] = typeof init === 'function' ? init() : init;
        return [states[slot], (next) => { states[slot] = typeof next === 'function' ? next(states[slot]) : next; }];
      },
      useRef(init) {
        const slot = refIdx++;
        if (!(slot in refs)) refs[slot] = { current: init };
        return refs[slot];
      },
      useEffect(fn, deps) {
        const slot = effectIdx++;
        const prev = effects[slot];
        const changed = !prev || !deps || deps.some((d, i) => d !== prev.deps[i]);
        effects[slot] = { fn, deps, changed };
      },
    };

    const exports = {};
    const h = (type, props, ...children) => ({ type, props: props ?? {}, children });
    runInNewContext(compiled, {
      exports,
      h,
      fragment: 'fragment',
      window: {
        setTimeout(fn) {
          const id = timerId++;
          pendingTimers.set(id, fn);
          return id;
        },
        clearTimeout(id) {
          pendingTimers.delete(id);
        },
      },
      AbortController,
      Date,
      Promise,
      require: (id) => {
        const mediaStub = {
          MEDIA_TYPE_ICONS: { movie: '🎬', series: '📺', book: '📚', game: '🎮' },
          MEDIA_TYPE_LABELS: { movie: 'Film', series: 'Dizi', book: 'Kitap', game: 'Oyun' },
          averageSeasonRating: (list) => (list && list.length ? Math.round((list.reduce((a, b) => a + b.rating, 0) / list.length) * 10) / 10 : undefined),
          localMediaDate: () => '2026-11-29',
        };
        const mediaSearchStub = {
          proxyPosterUrl: (u) => u,
          searchMediaCatalog: async (type, q) => {
            lookupCalls.push({ type, q });
            return [{ title: 'Dune', suggestedType: 'movie', year: '2021', creator: 'Denis Villeneuve' }];
          },
          fetchMediaRating: async () => null,
        };
        if (id === 'react') return hooks;
        if (id === '../../shared/media' || id === './media') return mediaStub;
        if (id === '../../shared/movieNames') return { displayTitle: item => item.title, displayYear: year => year };
        if (id === '../../shared/mediaSearch' || id === './mediaSearch') return mediaSearchStub;
        if (id === '../../shared/MediaHistory') return { MediaHistory: () => null, MediaRunHistory: () => null, ExistingMediaHint: () => null };
        if (id === '../../shared/MediaPoster') return { MediaPoster: () => null, sanitizeMediaProgress: (p) => p };
        if (id === '../../shared/MediaEditorPanels') return { MediaMetadata: () => null, SeasonScores: () => null };
        if (id === '../../shared/mediaForm') {
          const formSrc = readFileSync(new URL('../../shared/mediaForm.ts', import.meta.url), 'utf8');
          const formCompiled = ts.transpileModule(formSrc, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
          }).outputText;
          const formExports = {};
          runInNewContext(formCompiled, {
            exports: formExports,
            window: {
              setTimeout(fn) {
                const id = timerId++;
                pendingTimers.set(id, fn);
                return id;
              },
              clearTimeout(id) {
                pendingTimers.delete(id);
              },
            },
            AbortController,
            Date,
            Promise,
            require: (subId) => {
              if (subId === 'react') return hooks;
              if (subId === './media') return mediaStub;
              if (subId === './mediaSearch') return mediaSearchStub;
              if (subId === './mediaRefresh') return { lookupMetadata: async () => null };
              throw new Error('Unexpected shared/mediaForm import: ' + subId);
            },
          });
          return formExports;
        }
        throw new Error('Unexpected import: ' + id);
      },
    });

    const render = (strictDouble = false) => {
      stateIdx = 0;
      refIdx = 0;
      effectIdx = 0;
      const tree = exports.MobileMediaFormModal({
        editor: currentEditor,
        isEditingExisting: initialSuppressLookup,
        initialSuppressLookup,
        onChangeEditor: (updater) => {
          currentEditor = typeof updater === 'function' ? updater(currentEditor) : updater;
        },
        onClose: () => {},
        onSave: () => {},
        onDelete: () => {},
      });
      for (let i = 0; i < effects.length; i++) {
        if (!effects[i].changed) continue;
        cleanups[i]?.();
        cleanups[i] = effects[i].fn();
        if (strictDouble) {
          cleanups[i]?.();
          cleanups[i] = effects[i].fn();
        }
      }
      return tree;
    };

    const flushTimers = async () => {
      for (const [id, fn] of [...pendingTimers.entries()]) {
        pendingTimers.delete(id);
        fn();
      }
      await new Promise((r) => setImmediate(r));
    };

    return {
      render,
      flushTimers,
      lookupCalls,
      setEditorTitle: (title) => { currentEditor = { ...currentEditor, title }; },
    };
  }

  // 1. StrictMode double-effect keeps initial lookup suppressed; editing title clears suppression
  const mm1 = mountMobileModal({ id: 'mm1', type: 'movie', title: 'Interstellar', status: 'completed', createdAt: 1, updatedAt: 1 }, true);
  mm1.render(true);
  await mm1.flushTimers();
  assert.equal(mm1.lookupCalls.length, 0, 'StrictMode double-effect must keep initial lookup suppressed');
  mm1.setEditorTitle('Interstellar 2');
  mm1.render(false);
  await mm1.flushTimers();
  assert.deepEqual(mm1.lookupCalls, [{ type: 'movie', q: 'Interstellar 2' }]);

  // 2. Selecting candidate with identical type+title must not swallow subsequent user edit
  const mm2 = mountMobileModal({ id: 'mm2', type: 'movie', title: 'Dune', status: 'planned', createdAt: 1, updatedAt: 1 }, false);
  mm2.render(false);
  await mm2.flushTimers();
  const tree2 = mm2.render(false);
  assert.equal(mm2.lookupCalls.length, 1);

  const findSuggestion = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (String(node.props?.className ?? '').includes('mobile-media-suggestion-item')) return node;
    for (const child of node.children?.flat(Infinity) ?? []) {
      const hit = findSuggestion(child);
      if (hit) return hit;
    }
    return null;
  };
  const sugBtn = findSuggestion(tree2);
  assert.ok(sugBtn);
  sugBtn.props.onClick();
  mm2.render(false);
  await mm2.flushTimers();
  assert.equal(mm2.lookupCalls.length, 1);

  mm2.setEditorTitle('Dune 2');
  mm2.render(false);
  await mm2.flushTimers();
  assert.deepEqual(mm2.lookupCalls, [
    { type: 'movie', q: 'Dune' },
    { type: 'movie', q: 'Dune 2' },
  ]);
});

test('mobile weekly timeline isTaskScheduledOnMobileDate evaluates recurring and one-off tasks accurately across dates', () => {
  const env = runtime();
  const rec = env.load('shared/recurrence');
  const timelineExports = {};
  const timelineSrc = readFileSync(new URL('../src/MobileTimelineCard.tsx', import.meta.url), 'utf8');
  runInNewContext(
    ts.transpileModule(timelineSrc, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
    }).outputText,
    {
      exports: timelineExports,
      h: () => null,
      require: (name) => {
        if (name === 'react') return { useState: (v) => [v, () => {}] };
        if (name === './Icon') return { Icon: () => null };
        return env.load(posix.normalize(posix.join('mobile/src', name)));
      },
      Date,
    },
  );
  const { isTaskScheduledOnMobileDate } = timelineExports;
  const rule = {
    frequency: 'daily',
    interval: 1,
    weekdays: [],
    dayOfMonth: 1,
    start: '2026-12-07',
    time: '21:00',
    timezone: 'Europe/Istanbul',
    endDate: null,
    count: null,
  };
  const monAt = rec.zonedAt('2026-12-07', '21:00', rule.timezone);
  const dailyTask = {
    ...task,
    text: 'Şükür namazı kıl',
    dueDate: '2026-12-07',
    dueTime: '21:00',
    dueAt: monAt,
    timezone: rule.timezone,
    recurrence: rule,
    occurrenceAt: monAt,
  };

  for (const dStr of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']) {
    assert.equal(isTaskScheduledOnMobileDate(dailyTask, dStr), true);
  }
  assert.equal(isTaskScheduledOnMobileDate({ ...task, dueDate: '2026-12-08' }, '2026-12-08'), true);
  assert.equal(isTaskScheduledOnMobileDate({ ...task, dueDate: '2026-12-08' }, '2026-12-09'), false);
  assert.equal(isTaskScheduledOnMobileDate({ ...task, dueDate: null }, '2026-12-08'), false);
});

test('mobile ACK AI uses model-aware timeouts and bounded history in cloud client', async () => {
  const aiClient = runtime().load('mobile/src/mobileAiClient');
  const fakeState = { token: 'tok', name: 'iPhone', cursor: 0, records: [], queue: [], conflicts: [] };

  const seenTimeouts = [];
  const cloudFast = await aiClient.sendMobileAiPrompt(fakeState, {
    prompt: 'Bugün ne var?',
    model: 'fast',
    request: async (_s, path, _opts, timeoutMs) => {
      assert.equal(path, 'ai/chat');
      seenTimeouts.push(timeoutMs);
      return { ok: true, mode: 'cloud', reply: '**Hazır** yanıt' };
    },
  });
  assert.equal(cloudFast.mode, 'cloud');
  assert.equal(cloudFast.reply, '**Hazır** yanıt');

  await aiClient.sendMobileAiPrompt(fakeState, {
    prompt: 'Derin analiz yap',
    history: Array.from({length:18},(_,i)=>({role:i%2?'model':'user',text:'Mesaj '+i})),
    model: 'powerful',
    request: async (_s, _path, _opts, timeoutMs) => {
      seenTimeouts.push(timeoutMs);
      assert.equal(JSON.parse(_opts.body).messages.length,19);
      return { ok: true, mode: 'cloud', reply: 'Güçlü yanıt' };
    },
  });
  assert.deepEqual(seenTimeouts, [55_000, 135_000]);
});

test('editing or syncing a note on mobile preserves its position in place instead of moving it to the end', async () => {
  const store = runtime().load('mobile/src/store');
  let state = {
    ...store.emptyState(),
    token: 'paired',
    cursor: 3,
    syncSchema: 8,
    records: [
      { kind: 'notes', id: 'n1', version: 1, data: { title: 'İlk', content: 'A', updatedAt: 1 }, deleted: false, updatedAt: 1 },
      { kind: 'notes', id: 'n2', version: 1, data: { title: 'İkinci', content: 'B', updatedAt: 2 }, deleted: false, updatedAt: 2 },
      { kind: 'notes', id: 'n3', version: 1, data: { title: 'Üçüncü', content: 'C', updatedAt: 3 }, deleted: false, updatedAt: 3 },
    ],
  };

  // Editing the first note keeps it at index 0
  state = store.enqueue(state, mutation('notes', 'n1', { title: 'İlk (düzenlendi)', content: 'A2', updatedAt: 10 }, 1));
  assert.deepEqual(
    Array.from(state.records.filter(r => r.kind === 'notes').map(r => r.id)),
    ['n1', 'n2', 'n3']
  );

  // Syncing a remote update for the second note keeps it at index 1
  const synced = await store.synchronize(state, async (_s, path, options) => {
    if (path === 'mutations') {
      const m = JSON.parse(options.body);
      return { record: { kind: m.kind, id: m.id, version: m.baseVersion + 1, data: m.data, deleted: false, updatedAt: 10 } };
    }
    return {
      records: [
        { kind: 'notes', id: 'n2', version: 2, data: { title: 'İkinci (PC)', content: 'B2', updatedAt: 20 }, deleted: false, updatedAt: 20 },
      ],
      cursor: 4,
      more: false,
    };
  }, async () => {});

  assert.deepEqual(
    Array.from(synced.records.filter(r => r.kind === 'notes').map(r => r.id)),
    ['n1', 'n2', 'n3']
  );
  assert.equal(synced.records[0].data.title, 'İlk (düzenlendi)');
  assert.equal(synced.records[1].data.title, 'İkinci (PC)');
});

test('mobile noteOrder, noteOrderUpdatedAt, and noteOrderPending persist across restart and synchronize', async () => {
  const env = runtime(), store = env.load('mobile/src/store');
  let state = {
    ...store.emptyState(),
    token: 'paired',
    cursor: 2,
    syncSchema: 8,
    noteOrder: ['n2', 'n1'],
    noteOrderUpdatedAt: 1700000005000,
    noteOrderPending: true,
    records: [
      { kind: 'notes', id: 'n1', version: 1, data: { title: 'Bir', content: 'A', updatedAt: 1 }, deleted: false, updatedAt: 1 },
      { kind: 'notes', id: 'n2', version: 1, data: { title: 'İki', content: 'B', updatedAt: 2 }, deleted: false, updatedAt: 2 },
    ],
  };
  await store.saveState(state);
  const reloaded = await runtime(env.database).load('mobile/src/store').readState();
  assert.deepEqual(Array.from(reloaded.noteOrder), ['n2', 'n1']);
  assert.equal(reloaded.noteOrderUpdatedAt, 1700000005000);
  assert.equal(reloaded.noteOrderPending, true);

  const synced = await store.synchronize(reloaded, async () => ({ records: [], cursor: 2, more: false }), async () => {});
  assert.deepEqual(Array.from(synced.noteOrder), ['n2', 'n1']);
  assert.equal(synced.noteOrderUpdatedAt, 1700000005000);
  assert.equal(synced.noteOrderPending, true);
});

test('Mobil AI sohbeti doğrudan buluta gider, kaynakları ve takip geçmişini korur', async () => {
  const env = runtime(), store = env.load('mobile/src/store');
  const state = { ...store.emptyState(), token: 'paired', records: [{ kind: 'tasks', id: 't', data: task }] };
  const requests = [];
  store.api = async (_, path, options) => {
    if (path === 'ai/chat') {
      const parsed = JSON.parse(options.body);
      requests.push(parsed);
      return {
        ok: true,
        mode: 'cloud',
        reply: parsed.prompt === 'Merhaba' ? 'Selam!' : '1 açık görevin var: SD kart al.',
        ...(parsed.prompt === 'Merhaba' ? {} : { sources: ['tasks'], references: [{ source: 'tasks', id: 't', label: 'SD kart al' }] }),
      };
    }
    return { ok: true };
  };
  const client = env.load('mobile/src/mobileAiClient');
  const errors = [];
  const send = (text) => client.sendMobileAiChatMessage(state, text, { onError: (m) => { if (m) errors.push(m); } });
  await send('Merhaba');
  await send('Bugün ne yapmam lazım?');
  await send('Biraz daha detaylandır');
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 3);
  assert.equal('evidence' in requests[0], false);
  assert.equal(requests[2].messages.length, 5);
  const msgs = client.getMobileAiSnapshot().threads[0].messages;
  assert.equal(msgs[1].sources, undefined);
  assert.deepEqual(msgs[3].sources, ['tasks']);
  assert.equal(msgs[3].references[0].id, 't');
});

test('Görev tarihi değiştiğinde eski priority alanı yok sayılır ve tekrarsız görevde occurrenceAt null olur',()=>{
  const {buildTaskMutationData}=runtime().load('mobile/src/mobileAppHelpers');
  const data=buildTaskMutationData({editing:{data:{...task,priority:'important',occurrenceAt:12}},
    title:'Sınav',date:'2027-01-10',time:'12:00',reminder:false,reminderLead:0,projectId:'',recurrence:null});
  assert.equal('priority' in data,false);
  assert.equal(data.occurrenceAt,null);
  assert.equal(typeof data.dueAt,'number');
});

test('IndexedDB silinse bile localStorage oturum yedeği eşleşmeyi kurtarır ve bağlantı kesilince temizlenir', async () => {
  const backing = new Map();
  const fakeLocalStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => { backing.set(k, String(v)); },
    removeItem: (k) => { backing.delete(k); },
  };
  let persistCalls = 0;
  const fakeNavigator = { storage: { persist: async () => { persistCalls++; return true; } } };

  // 1. Save paired state -> backs up token + requests persistent storage
  const firstEnv = runtime(new IDBFactory(), { localStorage: fakeLocalStorage, navigator: fakeNavigator });
  const firstStore = firstEnv.load('mobile/src/store');
  await firstStore.saveState({ ...firstStore.emptyState(), token: 'iphone-token-123', name: 'IPhone 11', cursor: 42 });
  assert.ok(backing.has('ack-deck.mobile-session-backup.v1'));
  assert.equal(persistCalls, 1);

  // 2. Simulate iOS wiping IndexedDB while localStorage survives -> readState recovers token & name
  const wipedEnv = runtime(new IDBFactory(), { localStorage: fakeLocalStorage, navigator: fakeNavigator });
  const wipedStore = wipedEnv.load('mobile/src/store');
  const recovered = await wipedStore.readState();
  assert.equal(recovered.token, 'iphone-token-123');
  assert.equal(recovered.name, 'IPhone 11');
  assert.equal(recovered.cursor, 0);

  // 3. Explicit disconnect / revoke clears the localStorage backup
  await wipedStore.saveState(wipedStore.revokedState(recovered));
  assert.equal(backing.has('ack-deck.mobile-session-backup.v1'), false);
  const afterRevoke = await runtime(new IDBFactory(), { localStorage: fakeLocalStorage }).load('mobile/src/store').readState();
  assert.equal(afterRevoke.token, null);

  // 4. Existing paired IndexedDB without backup automatically populates backup on readState
  const legacyDb = new IDBFactory();
  await runtime(legacyDb).load('mobile/src/store').saveState({ ...firstStore.emptyState(), token: 'legacy-tok', name: 'Eski iPhone' });
  assert.equal(backing.has('ack-deck.mobile-session-backup.v1'), false);
  const migrated = await runtime(legacyDb, { localStorage: fakeLocalStorage }).load('mobile/src/store').readState();
  assert.equal(migrated.token, 'legacy-tok');
  assert.ok(backing.has('ack-deck.mobile-session-backup.v1'));
});

test('Açılışta geçici yedek okuma hatası yeniden denenir, kalıcı hata ilk kurulum sayılmaz', async () => {
  let blocked = true;
  const store = runtime(new IDBFactory(), {
    localStorage: { getItem() { if (blocked) throw Error('blocked'); return JSON.stringify({ token:'saved', name:'Iphone 11' }); } },
    setTimeout: (fn) => { blocked = false; fn(); },
  }).load('mobile/src/store');
  assert.equal((await store.consumePrefetchedState()).token, 'saved');
  const failed = runtime(new IDBFactory(), { localStorage: { getItem() { throw Error('blocked'); } }, setTimeout: fn => fn() }).load('mobile/src/store');
  await assert.rejects(failed.consumePrefetchedState(), /yedeği okunamadı/i);
});

test('Boş eski kayıtta yedek sunucuda doğrulanır, kapatılan oturum geri açılmaz', async () => {
  const db = new IDBFactory();
  const legacy = runtime(db).load('mobile/src/store');
  await legacy.saveState(legacy.emptyState());
  let calls = 0;
  const store = runtime(db, {
    localStorage: { getItem: () => JSON.stringify({token:'saved', name:'Iphone 11'}) },
    fetch: async () => { calls++; return {ok:true, json:async () => ({id:'phone', name:'Iphone 11'})}; },
  }).load('mobile/src/store');
  const state = await store.readState();
  assert.equal(state.token,'saved');
  assert.equal(calls,1);
  await store.saveState(store.revokedState(state));
  assert.equal((await store.readState()).token,null);
  assert.equal(calls,1);
});

test('Tek yetki hatasında geçerli oturum korunur, ikinci 401 iptali doğrular', async () => {
  let status = 200;
  const store = runtime(new IDBFactory(), {fetch:async () => ({ok:status===200,status,json:async()=>({id:'phone'})})}).load('mobile/src/store');
  const state = {...store.emptyState(),token:'mock'};
  assert.equal(await store.confirmRevocation(state),false);
  status = 503;
  assert.equal(await store.confirmRevocation(state),false);
  status = 401;
  assert.equal(await store.confirmRevocation(state),true);
});

test('Yedek doğrulanırken yapılan yeni eşleşme eski yedekle ezilmez', async () => {
  const db = new IDBFactory();
  const writer = runtime(db).load('mobile/src/store');
  await writer.saveState(writer.emptyState());
  const reader = runtime(db, {
    localStorage: { getItem: () => JSON.stringify({token:'old', name:'old'}) },
    fetch: async () => {
      await writer.saveState({...writer.emptyState(),token:'new',name:'new'});
      return {ok:true, json:async () => ({id:'old'})};
    },
  }).load('mobile/src/store');
  assert.equal((await reader.readState()).token,'new');
  assert.equal((await writer.readState()).token,'new');
});


test('Oturum ana kayıttan bağımsız kurtarılır, bağlantı kesilince yedek canlanmaz', async () => {
  const db = new IDBFactory();
  const store = runtime(db).load('mobile/src/store');
  async function loseCurrent() {
    const req = db.open('ack-deck-mobile-v1',1);
    await new Promise(resolve => { req.onsuccess = () => {
      const tx = req.result.transaction('state','readwrite');
      tx.objectStore('state').delete('current');
      tx.oncomplete = () => {req.result.close();resolve();};
    }; });
  }
  await store.saveState({...store.emptyState(),token:'fixture',name:'test'});
  await loseCurrent();
  const recovered = await store.readState();
  assert.equal(recovered.token,'fixture');
  await store.saveState(store.revokedState(recovered));
  await loseCurrent();
  const stale = runtime(db,{localStorage:{getItem:()=>JSON.stringify({token:'old'})}}).load('mobile/src/store');
  assert.equal((await stale.readState()).token,null);
});

test('Ağ yanıtı beklerken iki yerel kayıt tamamlanır, eski yanıt kuyruğu ezmez', async () => {
  const env=runtime(), store=env.load('mobile/src/store');
  const writes=env.load('mobile/src/mobileWrites').createMobileWrites();
  let state={...store.emptyState(),token:'mock'};
  const version=writes.version();
  let release;
  const network=new Promise(resolve=>{release=resolve});
  const pull=store.synchronize(state,async()=>network, next=>writes.checkpoint(version,async()=>{await store.saveState(next);state=next}));
  await Promise.all(['a','b'].map(id=>writes.edit(async()=>{
    state=store.enqueue(state,mutation('tasks',id,task));
    await store.saveState(state);
  })));
  release({records:[],cursor:12,more:false});
  await assert.rejects(pull, err=>err===writes.superseded);
  const saved=await store.readState();
  assert.equal(saved.queue.length,2);
  assert.equal(saved.cursor,0);
  assert.equal(saved.records.length,2);
});

test('Tanılama geçmişi sınırlı, tekrarları birleştirir ve bozuk girdileri reddeder',()=>{
  const data=new Map();
  const log=runtime(undefined,{localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}}).load('mobile/src/mobileDiagnostics');
  for(let i=0;i<40;i++)log.diagnostic(i%2?'syncError':'recovered');
  log.diagnostic('syncError');
  assert.equal(log.readDiagnostics().length,20);
  assert.equal(log.readDiagnostics()[0].count,2);
  log.diagnostic('secret-token');
  assert.ok(!JSON.stringify([...data]).includes('secret-token'));
});
