import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import crypto from 'node:crypto';
const domain=fs.readFileSync(new URL('../backend/domain.js',import.meta.url),'utf8'),adapter=fs.readFileSync(new URL('../backend/apps-script/Code.gs',import.meta.url),'utf8');
const signed=b=>[...b].map(x=>x>127?x-256:x),secret='test-secret-for-isolated-adapter-tests-only';
function harness(){
  const cache=new Map(),props={GATEWAY_SECRET:secret,ADMIN_EMAILS:'admin@example.test',APP_SPREADSHEET_ID:'test-database',SOURCE_SPREADSHEET_ID:'test-roster',DATABASE_FOLDER_ID:'private-database-folder'},lock={held:false,acquired:0,released:0,tryLock(){this.held=true;this.acquired++;return true;},waitLock(){this.held=true;},hasLock(){return this.held;},releaseLock(){this.held=false;this.released++;}};
  const ctx={console,Date,JSON,Math,Number,String,Object,Array,RegExp,Error,Set,encodeURIComponent,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]||null,setProperty:(k,v)=>props[k]=v,setProperties:values=>Object.assign(props,values),getProperties:()=>({...props})})},
    CacheService:{getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},LockService:{getScriptLock:()=>lock},
    Utilities:{getUuid:()=>crypto.randomUUID(),Charset:{UTF_8:'utf8'},DigestAlgorithm:{SHA_256:'sha256'},
      computeDigest:(alg,v)=>signed(crypto.createHash(alg).update(typeof v==='string'?v:Buffer.from(v.map(x=>(x+256)%256))).digest()),
      computeHmacSha256Signature:(v,k)=>signed(crypto.createHmac('sha256',k).update(v).digest()),
      base64Decode:v=>signed(Buffer.from(v,'base64')),base64Encode:v=>Buffer.from(v.map(x=>(x+256)%256)).toString('base64'),
      newBlob:v=>({getDataAsString:()=>Buffer.from(v.map(x=>(x+256)%256)).toString('latin1')})},
    ContentService:{MimeType:{JSON:'application/json'},createTextOutput:text=>({text,setMimeType(){return this;}})} };
  vm.createContext(ctx);vm.runInContext(domain,ctx);vm.runInContext(fs.readFileSync(new URL('../backend/diet.js',import.meta.url),'utf8'),ctx);vm.runInContext(fs.readFileSync(new URL('../backend/seating.js',import.meta.url),'utf8'),ctx);vm.runInContext(adapter,ctx);
  let state=ctx.TWYDomain.initial([{id:'test-student',name:'MURID DUMMY',className:'6H',active:true}]);state.settings.registrationOpen=true;state.settings.paymentDeadline='2099-11-20';
  const originalCommit=ctx.commitState_;
  ctx.loadState_=()=>structuredClone(state);ctx.loadStateFresh_=()=>structuredClone(state);ctx.commitState_=s=>{state=structuredClone(s);};
  function envelope(action,data={},identity={role:'public'},sessionToken=''){
    const timestamp=Date.now(),nonce=crypto.randomBytes(16).toString('hex'),body=JSON.stringify({action,data,identity,sessionToken,clientKey:'a'.repeat(32)});
    const signature=crypto.createHmac('sha256',secret).update(timestamp+'\n'+nonce+'\n'+body).digest('hex');
    return {postData:{contents:JSON.stringify({timestamp,nonce,body,signature})}};
  }
  const call=(action,data,identity,token)=>JSON.parse(ctx.doPost(envelope(action,data,identity,token)).text);
  return {ctx,cache,props,lock,envelope,call,originalCommit,get state(){return state;},set state(v){state=v;}};
}
const registration={studentId:'test-student',contactPhone:'0123456789',guardians:[{name:'WARIS DUMMY'}],idempotencyKey:'adapter-register-key-1'};
test('actual Apps Script handler checks HMAC and always releases lock',()=>{const h=harness(),e=h.envelope('public.state');const body=JSON.parse(e.postData.contents);body.signature='0'.repeat(64);e.postData.contents=JSON.stringify(body);const r=JSON.parse(h.ctx.doPost(e).text);assert.equal(r.ok,false);assert.equal(r.error.code,'UNAUTHORIZED');assert.equal(h.lock.released,0);});
test('actual handler rejects replayed signed envelope',()=>{const h=harness(),e=h.envelope('public.state');assert.equal(JSON.parse(h.ctx.doPost(e).text).ok,true);assert.equal(JSON.parse(h.ctx.doPost(e).text).error.code,'REPLAY');});
test('actual handler registration retry retains one registration and issues no access code',()=>{const h=harness(),a=h.call('public.register',registration),b=h.call('public.register',registration);assert.equal(a.ok,true);assert.equal(b.ok,true);assert.equal('accessCode' in a.data,false);assert.equal(a.data.registration.reference,b.data.registration.reference);assert.equal(h.state.registrations.length,1);assert.equal(h.ctx.TWYDomain.quota(h.state).reserved,1);assert.match(a.data.sessionToken,/^[a-f0-9]{64}$/);});
test('selected name requires matching phone and opens without reference or code',()=>{const h=harness(),r=h.call('public.register',registration).data;const good=h.call('auth.login',{studentId:registration.studentId,contactPhone:registration.contactPhone});assert.equal(good.ok,true);assert.equal(good.data.registered,true);assert.equal(good.data.registration.id,r.registration.id);assert.match(good.data.sessionToken,/^[a-f0-9]{64}$/);assert.equal(h.state.registrations.length,1);assert.equal(h.ctx.TWYDomain.quota(h.state).reserved,1);});
test('unregistered pupil returns clear status without creating registration or reserving seats',()=>{const h=harness(),before=JSON.stringify(h.state);const r=h.call('public.lookup',{studentId:registration.studentId});assert.equal(r.ok,true);assert.deepEqual(r.data,{registered:false});assert.equal(JSON.stringify(h.state),before);});
test('lookup rejects missing or unknown student selections',()=>{for(const data of [{},{studentId:'unknown'}]){const h=harness();assert.equal(h.call('public.lookup',data).error.code,'NOT_FOUND');}});
test('name search and existing registration lookup remain available after registration closes',()=>{const h=harness(),r=h.call('public.register',registration).data;h.state.settings.registrationOpen=false;assert.equal(h.call('public.search',{query:'MURID'}).ok,true);assert.equal(h.call('auth.login',{studentId:registration.studentId,contactPhone:registration.contactPhone}).data.registration.id,r.registration.id);});
test('same-name pupils in different classes open only selected student ID',()=>{const h=harness();h.state.students.push({id:'other-student',name:'MURID DUMMY',className:'6J',active:true});const first=h.call('public.register',registration).data;assert.equal(h.call('public.lookup',{studentId:'other-student'}).data.registered,false);assert.equal(h.call('auth.login',{studentId:'test-student',contactPhone:registration.contactPhone}).data.registration.id,first.registration.id);});
test('parent session is scoped to one registration; unauthenticated parent access fails',()=>{const h=harness(),r=h.call('public.register',registration).data;assert.equal(h.call('parent.get',{},undefined,r.sessionToken).ok,true);assert.equal(h.call('parent.get',{},undefined,'0'.repeat(64)).error.code,'UNAUTHORIZED');});
test('admin allowlist is checked in backend even when gateway-signed identity says admin',()=>{const h=harness();assert.equal(h.call('admin.dashboard',{}, {role:'admin',email:'not-allowed@example.test'}).error.code,'UNAUTHORIZED');assert.equal(h.call('admin.dashboard',{}, {role:'admin',email:'admin@example.test'}).ok,true);});
test('Apps Script search rate limit is enforced independently of gateway',()=>{const h=harness();for(let i=0;i<20;i++)assert.equal(h.call('public.search',{query:'MURID'}).ok,true);assert.equal(h.call('public.search',{query:'MURID'}).error.code,'RATE_LIMITED');});
test('receipt MIME spoof, oversized data, active PDF and PNG dimension bomb are rejected',()=>{const h=harness();const pdf=Buffer.from('%PDF-1.4\n/JavaScript bad').toString('base64');assert.throws(()=>h.ctx.validateReceipt_({base64:pdf,mimeType:'application/pdf'}),{code:'INVALID_RECEIPT'});assert.throws(()=>h.ctx.validateReceipt_({base64:Buffer.from('<html>bad</html>').toString('base64'),mimeType:'image/png'}),{code:'INVALID_RECEIPT'});assert.throws(()=>h.ctx.validateReceipt_({base64:'A'.repeat(7000001),mimeType:'image/png'}),{code:'INVALID_RECEIPT'});const png=Buffer.alloc(24);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);png.writeUInt32BE(50000,16);png.writeUInt32BE(50000,20);assert.throws(()=>h.ctx.validateReceipt_({base64:png.toString('base64'),mimeType:'image/png'}),{code:'INVALID_RECEIPT'});});
test('receipt hash uses actual bytes and is independent of filename',()=>{const h=harness(),bytes=Buffer.from('%PDF-1.4\nTEST DOCUMENT ONLY\n%%EOF'),r=h.ctx.validateReceipt_({base64:bytes.toString('base64'),mimeType:'application/pdf',name:'any-name.pdf'});assert.equal(r.sha256,crypto.createHash('sha256').update(bytes).digest('hex'));});
test('privacy checks inspect later permission pages and reject a broad grant',()=>{const h=harness();let calls=0;h.ctx.api_=()=>++calls===1?{permissions:[{role:'owner',type:'user'}],nextPageToken:'next'}:{permissions:[{role:'reader',type:'anyone'}]};assert.throws(()=>h.ctx.assertPrivateFolder_('folder'),{code:'UNSAFE_STORAGE'});assert.equal(calls,2);});
test('limited-access inherited metadata visibility is not mistaken for access to contents',()=>{const h=harness();h.ctx.api_=()=>({permissions:[{role:'owner',type:'user'},{role:'reader',type:'anyone',view:'metadata'}]});assert.doesNotThrow(()=>h.ctx.assertPrivateFolder_('folder'));});
test('database privacy rejects original roster ID and wrong-parent app workbook',()=>{const h=harness();h.props.APP_SPREADSHEET_ID=h.props.SOURCE_SPREADSHEET_ID;assert.throws(()=>h.ctx.assertAppDatabase_(),{code:'UNSAFE_STORAGE'});h.props.APP_SPREADSHEET_ID='test-database';h.ctx.api_=()=>({mimeType:'application/vnd.google-apps.spreadsheet',parents:['wrong-folder']});assert.throws(()=>h.ctx.assertAppDatabase_(),{code:'UNSAFE_STORAGE'});});
test('same-name pupils across classes retain separate immutable IDs on sync',()=>{const h=harness();h.ctx.SpreadsheetApp={openById:()=>({getSheetByName:()=>({getLastRow:()=>2,getRange:()=>({getDisplayValues:()=>[['NAMA SAMA','6H'],['NAMA SAMA','6J']]})})})};const state=h.ctx.TWYDomain.initial([{id:'existing-student',name:'NAMA SAMA',className:'6H',active:true}]);const r=h.ctx.syncRoster_(state);assert.equal(r.students,2);assert.equal(state.students[0].id,'existing-student');assert.notEqual(state.students[0].id,state.students[1].id);assert.equal(h.ctx.TWYDomain.assertIntegrity(state),true);});
test('unique student class correction preserves existing immutable ID',()=>{const h=harness();h.ctx.SpreadsheetApp={openById:()=>({getSheetByName:()=>({getLastRow:()=>1,getRange:()=>({getDisplayValues:()=>[['NAMA UNIK','6J']]})})})};const state=h.ctx.TWYDomain.initial([{id:'keep-this-id',name:'NAMA UNIK',className:'6H',active:true}]);h.ctx.syncRoster_(state);assert.equal(state.students[0].id,'keep-this-id');assert.equal(state.students[0].className,'6J');});
test('state chunks are lossless and never split a Unicode surrogate pair',()=>{const h=harness(),state=h.state;state.settings.unicode='a'.repeat(37900)+'🌟'.repeat(800);const rows=h.ctx.rows_(state,'STATE_STORE');for(const [,chunk]of rows){const end=chunk.charCodeAt(chunk.length-1);assert.ok(!(end>=0xD800&&end<=0xDBFF));assert.ok(chunk.length<=38000);}assert.equal(rows.map(r=>r[1]).join(''),JSON.stringify(state));});
test('commit uses one atomic Sheets request containing every mirror and canonical state, string values never formulas',()=>{const h=harness();const names=Object.keys(h.ctx.TWY_TABLES);h.ctx.database_=()=>({getId:()=>h.props.APP_SPREADSHEET_ID,getSheetByName:name=>({getSheetId:()=>names.indexOf(name),getMaxRows:()=>1000,getLastRow:()=>5})});let calls=[];h.ctx.api_=(url,method,body)=>{calls.push({url,method,body});return {};};const state=h.state;state.students[0].name='=DO_NOT_EXECUTE';h.originalCommit(state);assert.equal(calls.length,1);assert.equal(calls[0].body.requests.length,names.length);const update=calls[0].body.requests[0].updateCells;assert.equal(update.rows[1].values[1].userEnteredValue.stringValue,'=DO_NOT_EXECUTE');assert.ok(!JSON.stringify(calls).includes('formulaValue'));});

test('removed recovery-code endpoint cannot generate codes',()=>{const h=harness();assert.equal(h.call('admin.resetAccess',{}, {role:'admin',email:'admin@example.test'}).error.code,'NOT_FOUND');});
test('ambiguous successful receipt commit reconciles fresh state and retains the valid Drive file',()=>{const h=harness(),r=h.call('public.register',registration).data,prior=structuredClone(h.state);h.props.RECEIPT_FOLDER_ID='private-receipts';let trashed=false,created=0,fresh=0;h.ctx.assertPrivateFolder_=()=>{};h.ctx.DriveApp={getFolderById:()=>({createFile:()=>{created++;return {getId:()=> 'receipt-file-test',setTrashed:()=>{trashed=true;}};}})};h.ctx.loadState_=()=>structuredClone(prior);h.ctx.loadStateFresh_=()=>{fresh++;return structuredClone(h.state);};h.ctx.commitState_=s=>{h.state=structuredClone(s);throw new Error('Lost commit acknowledgement');};const pdf=Buffer.from('%PDF-1.4\nTEST RECEIPT ONLY\n%%EOF');const payload={base64:pdf.toString('base64'),mimeType:'application/pdf',amountCents:15000,idempotencyKey:'ambiguous-receipt-key'};const result=h.call('parent.receipt',payload,undefined,r.sessionToken);assert.equal(result.ok,false);assert.equal(created,1);assert.equal(fresh,1);assert.equal(trashed,false);assert.equal(h.state.receipts.length,1);h.ctx.loadState_=()=>structuredClone(h.state);h.ctx.commitState_=s=>{h.state=structuredClone(s);};assert.equal(h.call('parent.receipt',payload,undefined,r.sessionToken).ok,true);assert.equal(created,1);});

test('name alone and wrong telephone never return private records or sessions',()=>{const h=harness();h.call('public.register',registration);for(const contactPhone of ['', '0199999999']){const r=h.call('auth.login',{studentId:registration.studentId,contactPhone});assert.equal(r.ok,false);assert.equal(r.error.code,'UNAUTHORIZED');assert.equal(r.data,undefined);}const lookup=h.call('public.lookup',{studentId:registration.studentId});assert.deepEqual(lookup.data,{registered:true});});
test('legacy international stored telephone authenticates with simple local format',()=>{const h=harness();h.call('public.register',registration);h.state.registrations[0].contactPhone='+60123456789';h.state.guardians[0].phone='+60123456789';const r=h.call('auth.login',{studentId:registration.studentId,contactPhone:'012-345 6789'});assert.equal(r.ok,true);assert.equal(r.data.registration.contactPhone,'0123456789');assert.equal(r.data.registration.guardians[0].phone,'0123456789');});
test('name-only sessions from previous runtime are rejected',()=>{const h=harness(),r=h.call('public.register',registration).data;delete h.state.sessions[0].authVersion;assert.equal(h.call('parent.get',{},undefined,r.sessionToken).error.code,'UNAUTHORIZED');const login=h.call('auth.login',{studentId:registration.studentId,contactPhone:registration.contactPhone});assert.equal(h.call('parent.get',{},undefined,login.data.sessionToken).ok,true);});
test('wrong phone attempts are rate limited independently of gateway',()=>{const h=harness();h.call('public.register',registration);for(let i=0;i<5;i++)assert.equal(h.call('auth.login',{studentId:registration.studentId,contactPhone:'0199999999'}).error.code,'UNAUTHORIZED');assert.equal(h.call('auth.login',{studentId:registration.studentId,contactPhone:registration.contactPhone}).error.code,'RATE_LIMITED');});
test('search cache reuses roster without transaction lock or private state caching',()=>{const h=harness();h.call('public.register',registration);let loads=0;h.ctx.loadState_=()=>{loads++;return structuredClone(h.state);};h.lock.tryLock=()=>{throw new Error('Search must not acquire write lock');};assert.equal(h.call('public.search',{query:'MURID'}).ok,true);assert.equal(h.call('public.search',{query:'DUMMY'}).ok,true);assert.equal(loads,1);const cached=h.cache.get('search-roster-v2');assert.ok(!cached.includes('contactPhone'));assert.ok(!cached.includes('0123456789'));assert.ok(!cached.includes('payments'));});

test('private roster action rejects a public identity even in a valid envelope',()=>{const h=harness();assert.equal(h.call('internal.searchRoster',{}).error.code,'UNAUTHORIZED');assert.equal(h.call('internal.searchRoster',{}, {role:'gateway'}).data.students.length,1);});
function verifiedPassFixture(){const h=harness(),registered=h.call('public.register',registration).data;const context={id:()=>crypto.randomUUID(),now:()=>new Date().toISOString(),actor:'test'};const receipt=h.ctx.TWYDomain.submitReceipt(h.state,registered.registration.id,{idempotencyKey:'pass-test-receipt-key',sha256:'e'.repeat(64),driveFileId:'private-dummy',mimeType:'image/png',sizeBytes:100,amountCents:15000},context);h.call('admin.reviewPayment',{paymentId:receipt.registration.payments[0].id,status:'VERIFIED',verifiedAmountCents:15000},{role:'admin',email:'admin@example.test'});return {h,registered};}
test('pass endpoint returns no QR for unverified payment and requires parent session',()=>{const h=harness(),r=h.call('public.register',registration).data;assert.equal(h.call('parent.pass',{},undefined,r.sessionToken).data.pass.available,false);assert.equal(h.call('parent.pass',{},undefined,r.sessionToken).data.pass.code,undefined);assert.equal(h.call('parent.pass',{}).error.code,'UNAUTHORIZED');});
test('one opaque stable QR per registration, inspect and check-in require organizer access',()=>{const {h,registered}=verifiedPassFixture(),admin={role:'admin',email:'admin@example.test'};const a=h.call('parent.pass',{},undefined,registered.sessionToken).data.pass,b=h.call('parent.pass',{},undefined,registered.sessionToken).data.pass;assert.match(a.code,/^TWY26-[a-f0-9]{64}$/);assert.equal(a.code,b.code);assert.ok(!a.code.includes('0123456789'));assert.equal(h.call('admin.inspectPass',{code:a.code}).error.code,'UNAUTHORIZED');assert.equal(h.call('admin.inspectPass',{code:a.code},admin).ok,true);assert.equal(h.call('admin.inspectPass',{code:'TWY26-'+'0'.repeat(64)},admin).error.code,'INVALID_PASS');h.state.settings.eventDate=new Date(Date.now()+8*3600000).toISOString().slice(0,10);assert.equal(h.call('admin.checkIn',{code:a.code,personIds:a.people.map(p=>p.id)},admin).data.alreadyUsed,false);assert.equal(h.call('admin.checkIn',{code:a.code,personIds:a.people.map(p=>p.id)},admin).data.alreadyUsed,true);assert.equal(h.state.audit.filter(a=>a.action==='ATTENDANCE_CHECKED_IN').length,1);});

function adminReceiptFixture() {
  const h = harness();
  const registered = h.call('public.register', {...registration, guardians:[]}).data.registration;
  let created = 0;
  h.props.RECEIPT_FOLDER_ID = 'private-receipts';
  h.ctx.assertPrivateFolder_ = () => {};
  h.ctx.DriveApp = {getFolderById:() => ({createFile:() => {
    created++;
    return {getId:() => 'receipt-file-' + created, setTrashed:() => {}};
  }})};
  const input = {
    recordReceipt:true, registrationId:registered.id, method:'CASH',
    note:'Tajaan guru diterima secara tunai.', amountCents:12000,
    idempotencyKey:'admin-cash-receipt-test',
    base64:Buffer.from('%PDF-1.4\nTEST CASH RECORD\n%%EOF').toString('base64'),
    mimeType:'application/pdf'
  };
  return {h,input,get created(){return created;}};
}
test('cash recording requires allowed admin, creates evidence once and retains existing state structure', () => {
  const f = adminReceiptFixture(), {h,input} = f;
  const fields = Object.keys(h.state).sort();
  assert.equal(h.call('admin.reviewPayment',input).error.code,'UNAUTHORIZED');
  const result = h.call('admin.reviewPayment',input,{role:'admin',email:'admin@example.test'});
  assert.equal(result.ok,true);
  assert.equal(result.data.registration.verifiedCents,12000);
  assert.equal(result.data.registration.passEligible,true);
  assert.deepEqual(Object.keys(result.data),['registration']);
  assert.deepEqual(Object.keys(h.state).sort(),fields);
  assert.equal(h.call('admin.reviewPayment',input,{role:'admin',email:'admin@example.test'}).ok,true);
  assert.equal(f.created,1);
  assert.equal(h.state.payments.length,1);
  assert.equal(h.state.receipts.length,1);
  assert.equal(h.state.audit.filter(a=>a.action==='ADMIN_RECEIPT_RECORDED').length,1);
  assert.equal(h.call('admin.reviewPayment',{...input,method:'TRANSFER'},{role:'admin',email:'admin@example.test'}).error.code,'IDEMPOTENCY_CONFLICT');
});
test('organizer transfer upload remains pending and does not enable attendance pass', () => {
  const {h,input} = adminReceiptFixture();
  const result = h.call('admin.reviewPayment',{...input,method:'TRANSFER'},{role:'admin',email:'admin@example.test'});
  assert.equal(result.ok,true);
  assert.equal(result.data.registration.verifiedCents,0);
  assert.equal(result.data.registration.passEligible,false);
  assert.equal(h.state.payments[0].status,'PENDING');
  assert.match(h.state.payments[0].reviewNote,/PINDAHAN/);
  assert.equal(h.call('admin.reviewPayment',{...input,method:'CASH'},{role:'admin',email:'admin@example.test'}).error.code,'IDEMPOTENCY_CONFLICT');
});
test('cash input rejects missing note, invalid amount and reused receipt before writing files', () => {
  for (const change of [{note:''},{amountCents:-1},{method:'OTHER'}]) {
    const f = adminReceiptFixture();
    assert.equal(f.h.call('admin.reviewPayment',{...f.input,...change},{role:'admin',email:'admin@example.test'}).ok,false);
    assert.equal(f.created,0);
  }
});

test('meal endpoints require matching parent session or verified organizer and do not expose script properties',()=>{
  const h=harness(),r=h.call('public.register',registration).data;
  const snapshot=structuredClone(h.state);
  assert.equal(h.call('parent.get',{section:'mealPreferences'}).error.code,'UNAUTHORIZED');
  assert.equal(h.call('admin.dashboard',{section:'mealPreferences'}).error.code,'UNAUTHORIZED');
  const read=h.call('parent.get',{section:'mealPreferences'},undefined,r.sessionToken);
  assert.equal(read.ok,true);assert.equal(read.data.diet.answered,false);
  assert.equal(read.data.diet.people.length,2);
  const summary=h.call('admin.dashboard',{section:'mealPreferences'}, {role:'admin',email:'admin@example.test'});
  assert.equal(summary.ok,true);assert.equal(summary.data.unansweredFamilies,1);
  assert.ok(!JSON.stringify(summary).includes(secret));
  assert.deepEqual(h.state,snapshot);
});
test('saving a meal preference writes only its namespace and leaves complete canonical state unchanged',()=>{
  const h=harness(),r=h.call('public.register',registration).data,snapshot=structuredClone(h.state);
  const originalSave=h.ctx.TWYDiet.save;
  h.ctx.TWYDiet.save=(s,id,input)=>originalSave(s,id,input,Date.parse('2026-11-28T06:00:00Z'));
  const ids=h.call('parent.get',{section:'mealPreferences'},undefined,r.sessionToken).data.diet.people.map(p=>p.id);
  const saved=h.call('parent.update',{section:'mealPreferences',choice:'VEGETARIAN',personIds:ids},undefined,r.sessionToken);
  assert.equal(saved.ok,true);assert.equal(saved.data.diet.vegetarianCount,2);
  assert.deepEqual(h.state,snapshot);
  assert.ok(h.props['DIET_RESPONSE_V1_'+r.registration.id]);
  const again=h.call('parent.update',{section:'mealPreferences',choice:'NONE',personIds:[]},undefined,r.sessionToken);
  assert.equal(again.data.diet.vegetarianCount,0);
  assert.equal(h.call('admin.dashboard',{section:'mealPreferences'}, {role:'admin',email:'admin@example.test'}).data.vegetarianCount,0);
  assert.deepEqual(h.state,snapshot);
});

function seatingFixture(){
 const h=harness(),r=h.call('public.register',registration).data;
 const row={registrationId:r.registration.id,studentId:registration.studentId,studentTable:'M1',parentTable:'P1',guardianIds:r.registration.guardians.map(g=>g.id)};
 return {h,r,row,admin:{role:'admin',email:'admin@example.test'}};
}
test('seating is private, parent-scoped and leaves canonical state unchanged',()=>{
 const {h,r,row,admin}=seatingFixture(),before=structuredClone(h.state);
 assert.equal(h.call('admin.settings',{section:'seating',assignments:[row]}).error.code,'UNAUTHORIZED');
 assert.equal(h.call('parent.get',{section:'seating'}).error.code,'UNAUTHORIZED');
 assert.equal(h.call('admin.settings',{section:'seating',assignments:[row]},admin).data.saved,1);
 assert.deepEqual(h.state,before);
 const own=h.call('parent.get',{section:'seating',registrationId:'another-family'},undefined,r.sessionToken).data.seating;
 assert.equal(own.parentTable,'P1');assert.equal(own.studentTable,'M1');assert.equal(own.needsReview,false);
 assert.ok(!JSON.stringify(own).includes(r.registration.id));
 assert.equal(h.call('parent.pass',{},undefined,r.sessionToken).data.pass.seating.parentTable,'P1');
 assert.deepEqual(h.state,before);
});
test('seating rejects invalid table and mismatched guests before storing anything',()=>{
 for(const change of [{studentTable:'M8'},{parentTable:'P99'},{guardianIds:[]},{studentId:'wrong'},{registrationId:'wrong'}]){
  const {h,row,admin}=seatingFixture(),before=structuredClone(h.state);
  assert.equal(h.call('admin.settings',{section:'seating',assignments:[{...row,...change}]},admin).ok,false);
  assert.equal(Object.keys(h.props).some(k=>k.startsWith('SEATING_PLAN_')),false);assert.deepEqual(h.state,before);
 }
 const {h,row,admin}=seatingFixture();
 assert.equal(h.call('admin.settings',{section:'seating',assignments:[row,row]},admin).ok,false);
 assert.equal(h.call('admin.settings',{section:'seating',assignments:[]},admin).ok,false);
});
test('changed family does not silently reuse an outdated parent-table assignment',()=>{
 const {h,r,row,admin}=seatingFixture();h.call('admin.settings',{section:'seating',assignments:[row]},admin);
 h.state.guardians.push({id:'new-guest',registrationId:r.registration.id,name:'EXTRA TEST GUEST',phone:'0123456789',active:true});
 const own=h.call('parent.get',{section:'seating'},undefined,r.sessionToken).data.seating;
 assert.equal(own.needsReview,true);assert.equal(own.parentTable,null);assert.equal(own.studentTable,'M1');
});
test('scan and partial check-in retain seating and the original QR',()=>{
 const {h,r,row,admin}=seatingFixture();h.call('admin.settings',{section:'seating',assignments:[row]},admin);
 const reg=h.state.registrations[0];h.state.receipts.push({id:'test-receipt',registrationId:reg.id});h.state.payments.push({id:'test-paid',receiptId:'test-receipt',registrationId:reg.id,amountCents:15000,status:'VERIFIED'});
 h.state.settings.eventDate=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 const code=h.ctx.attendanceCode_(reg.id),inspected=h.call('admin.inspectPass',{code},admin).data.pass;
 assert.equal(inspected.seating.parentTable,'P1');
 const checked=h.call('admin.checkIn',{code,personIds:[inspected.people[0].id]},admin);
 assert.equal(checked.ok,true);assert.equal(checked.data.pass.seating.parentTable,'P1');assert.equal(checked.data.pass.seating.studentTable,'M1');
 assert.equal(checked.data.addedCount,1);assert.equal(h.ctx.attendanceCode_(reg.id),code);
 assert.equal(h.call('parent.pass',{},undefined,r.sessionToken).data.pass.checkedInCount,1);
});

test('organizer name lookup opens the family without QR and cannot be called publicly',()=>{
 const {h,r,row,admin}=seatingFixture();h.call('admin.settings',{section:'seating',assignments:[row]},admin);
 assert.equal(h.call('admin.inspectPass',{registrationId:r.registration.id}).error.code,'UNAUTHORIZED');
 assert.equal(h.call('admin.inspectPass',{registrationId:r.registration.id},{role:'admin',email:'outsider@example.test'}).error.code,'UNAUTHORIZED');
 const before=structuredClone(h.state),result=h.call('admin.inspectPass',{registrationId:r.registration.id},admin);
 assert.equal(result.ok,true);assert.equal(result.data.pass.people.length,2);assert.equal(result.data.pass.guardianCount,1);assert.equal(result.data.pass.seating.parentTable,'P1');assert.deepEqual(h.state,before);
 assert.equal(h.call('admin.inspectPass',{registrationId:'missing'},admin).error.code,'NOT_FOUND');
});
test('name-based arrival records selected people, late arrivals and retries without counting anyone twice',()=>{
 const {h,r,row,admin}=seatingFixture();h.call('admin.settings',{section:'seating',assignments:[row]},admin);
 h.state.receipts.push({id:'counter-receipt',registrationId:r.registration.id});h.state.payments.push({id:'counter-payment',receiptId:'counter-receipt',registrationId:r.registration.id,amountCents:15000,status:'VERIFIED'});
 const id=r.registration.id,people=h.call('admin.inspectPass',{registrationId:id},admin).data.pass.people;
 h.state.settings.eventDate='2099-12-02'; // Keep the pre-event assertion independent of the real graduation date.
 const before=structuredClone(h.state);
 assert.equal(h.call('admin.checkIn',{registrationId:id,personIds:[people[0].id]},admin).error.code,'EVENT_NOT_TODAY');assert.deepEqual(h.state,before);
 h.state.settings.eventDate=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 const first=h.call('admin.checkIn',{registrationId:id,personIds:[people[0].id]},admin);assert.equal(first.ok,true);assert.equal(first.data.pass.checkedInCount,1);
 const second=h.call('admin.checkIn',{registrationId:id,personIds:[people[1].id]},admin);assert.equal(second.ok,true);assert.equal(second.data.pass.checkedInCount,2);assert.equal(second.data.pass.seating.parentTable,'P1');
 const again=h.call('admin.checkIn',{registrationId:id,personIds:people.map(p=>p.id)},admin);assert.equal(again.ok,true);assert.equal(again.data.alreadyUsed,true);assert.equal(again.data.addedCount,0);assert.equal(h.state.registrations[0].attendance.partySize,2);
});
test('counter lookup retains payment checks and rejects person IDs from outside the selected family',()=>{
 const {h,r,admin}=seatingFixture(),id=r.registration.id;h.state.settings.eventDate=new Date(Date.now()+8*3600000).toISOString().slice(0,10);const before=structuredClone(h.state);
 assert.equal(h.call('admin.checkIn',{registrationId:id,personIds:['guardian:someone-else']},admin).error.code,'SELECT_PEOPLE');
 assert.equal(h.call('admin.checkIn',{registrationId:id,personIds:['student:'+registration.studentId]},admin).error.code,'PASS_NOT_READY');
 assert.equal(h.call('admin.checkIn',{registrationId:id,personIds:['student:'+registration.studentId]}).error.code,'UNAUTHORIZED');assert.deepEqual(h.state,before);
});
