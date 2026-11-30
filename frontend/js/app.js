import {seatingCard} from './seating.js';
import {eventPresentation} from './event-presentation.js';
import {pending} from './pending.js';
import {formatPhone,bindPhoneInputs} from './phone.js';
import {api,config,money,escapeHTML as E,key,receiptPayload} from './api.js';
const $=s=>document.querySelector(s),dialog=$('#flow-dialog'),content=$('#flow-content');
let official=null,sessionToken='',currentRegistration=null,draft=null,success=null,guideReturn=false,guideGroup='students',previousFocus=null,busy=false;
const labels={PENDING:'Menunggu semakan',VERIFIED:'Disahkan',REJECTED:'Perlu pembetulan'};
if(config.preview)$('#preview-banner').hidden=false;
function toast(message){const el=$('#toast');el.textContent=message;el.hidden=false;setTimeout(()=>{el.hidden=true;},4000);}
function message(text){let el=content.querySelector('.form-message');if(!el){el=document.createElement('div');el.className='form-message';el.setAttribute('role','alert');content.querySelector('.flow-panel')?.append(el);}el.textContent=text;el.scrollIntoView({block:'nearest'});}
let cancelStudentSearch = () => {};
function showDialog(html){cancelStudentSearch();if(!dialog.open){previousFocus=document.activeElement;dialog.showModal();document.body.style.overflow='hidden';}content.innerHTML=html;dialog.classList.toggle('is-guide',!!content.querySelector('.guide-panel'));dialog.classList.toggle('is-pass',!!content.querySelector('#attendance-qr'));bindPhoneInputs(content);dialog.scrollTop=0;setTimeout(()=>{const f=content.querySelector('h2');if(f){f.tabIndex=-1;f.focus({preventScroll:true});}},0);}
function closeDialog(){if(busy)return;cancelStudentSearch();dialog.close();document.body.style.overflow='';previousFocus?.focus();}
$('#close-flow').addEventListener('click',()=>{if(busy)return;if(success){showGuide(true);return;}closeDialog();});
dialog.addEventListener('cancel',e=>{if(busy||success){e.preventDefault();if(success&&!busy)showGuide(true);}else {cancelStudentSearch();document.body.style.overflow='';}});
const miniLogo=()=>'<img class="flow-mini-logo" src="assets/logo-secondary.webp" alt="The Wonder Years 2026">';
function panel(title,lead,body,step=0){return `<div class="flow-panel">${miniLogo()}${step?`<p class="step-label">PENDAFTARAN · LANGKAH ${step} DARIPADA 3</p><div class="step-dots" aria-hidden="true">${[1,2,3].map(n=>`<span class="${n<=step?'active':''}"></span>`).join('')}</div>`:''}<h2 id="flow-title">${title}</h2>${lead?`<p class="lead">${lead}</p>`:''}${body}</div>`;}
async function run(task, feedback = 'Sedang menyemak…') {
  if (busy) return;
  busy = true;
  content.querySelector('.form-message')?.remove();
  const done = pending(content, $('#flow-status'), feedback);
  const close = $('#close-flow');
  close.disabled = true;
  try {
    await task();
  } catch (e) {
    message(e.message);
    if (e.code === 'QUOTA_FULL') refreshPublic().catch(() => {});
  } finally {
    done();
    close.disabled = false;
    busy = false;
  }
}

const landingDefaults = {eventDate:'2026-12-02',paymentDeadline:'2026-11-22',registrationOpen:false};
let accessIntent = 'profile';
function updateLanding() {
  const presentation = eventPresentation(official?.settings || landingDefaults);
  $('#registration-status').textContent = presentation.closed ? 'Pendaftaran telah ditutup' : 'Pendaftaran dibuka';
  $('#event-countdown').textContent = presentation.countdown;
  $('#event-access-copy').textContent = presentation.description;
  document.querySelectorAll('[data-access-label]').forEach(label => { label.textContent = presentation.label; });
  document.querySelector('[data-action="access"] [data-access-label]').textContent = presentation.closed ? presentation.label : 'Daftar Kehadiran';
  $('#preparation-note').textContent = presentation.qrMode
    ? 'Simpan QR keluarga sebelum hadir. QR tersedia selepas bayaran penuh disahkan oleh Urus Setia.'
    : 'Pendaftaran telah ditutup. Keluarga berdaftar masih boleh menyemak maklumat dan menghantar resit.';
}
updateLanding();
setInterval(updateLanding, 60000);
let publicRequest;
function refreshPublic({ afterWrite = false } = {}) {
  if (afterWrite) publicRequest = null;
  if (publicRequest) return publicRequest;
  const request = api('public.state').then(result => {
    if (publicRequest !== request) return result;
    official = result;
    $('#student-package-price').textContent = money(official.settings.studentFeeCents);
    updateLanding();
    return result;
  }).finally(() => {
    if (publicRequest === request) publicRequest = null;
  });
  publicRequest = request;
  return request;
}
refreshPublic().catch(() => {});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){updateLanding();refreshPublic().catch(()=>{});}
});
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
  const action = button.dataset.action;
  if (action === 'access' && !eventPresentation(official?.settings || landingDefaults).closed) {
    accessIntent = 'profile';
    startRegistration();
    return;
  }
  if (action === 'access' || action === 'return') {
    accessIntent = eventPresentation(official?.settings || landingDefaults).qrMode ? 'pass' : 'profile';
    showLogin();
  }
  if (action === 'guide') showGuide(false);
  if (action === 'privacy') showPrivacy();
}));
function startRegistration() {
  draft = {student:null,contactPhone:'',guardians:[],attending:false,idempotencyKey:key(),receiptKey:key(),updateKey:key(),saved:false};
  sessionToken = '';
  currentRegistration = null;
  success = null;
  showStudent(false, refreshPublic().then(result => ({result}), error => ({error})));
}

function showStudent(returning = false, openingCheck) {
  showDialog(panel(returning?'Semak pendaftaran anak.':'Siapa bintang kecil kita?','Taip sekurang-kurangnya tiga huruf nama anak, kemudian pilih nama dan kelas yang betul.',`<div class="field search-wrap"><span id="student-search-label">Nama murid</span><input id="student-search" type="search" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-controls="student-options" aria-expanded="false" aria-labelledby="student-search-label" value="${E(draft.student?.name||'')}" placeholder="Cari nama anak…"><ul id="student-options" class="suggestions" role="listbox"></ul><small id="search-status" role="status"></small></div><div id="student-selected">${selectedStudent()}</div><div class="hp-field" aria-hidden="true"><label>Laman web<input id="website" autocomplete="off" tabindex="-1"></label></div><div class="flow-actions"><button class="button button-navy" id="student-next" ${draft.student?'':'disabled'}>${returning?'SEMAK PENDAFTARAN':'SETERUSNYA'} <span aria-hidden="true">→</span></button></div>`,returning?0:1));
  const input = $('#student-search');
  const options = $('#student-options');
  const status = $('#search-status');
  const next = $('#student-next');
  const selected = $('#student-selected');
  const searchResults = new Map();
  let timer, controller, serial = 0, students = [];

  cancelStudentSearch = () => {
    serial++;
    clearTimeout(timer);
    controller?.abort();
    searchResults.clear();
    cancelStudentSearch = () => {};
  };

  function renderResults(matches) {
    students = matches;
    status.textContent = matches.length ? 'Pilih nama yang sepadan.' : 'Tiada padanan. Cuba bahagian lain nama anak.';
    options.innerHTML = matches.map((student, index) =>
      `<li role="option" id="student-option-${index}" aria-selected="false"><button type="button" data-index="${index}"><span>${E(student.name)}</span><span class="class-badge">${E(student.className)}</span></button></li>`
    ).join('');
    input.setAttribute('aria-expanded', String(matches.length > 0));
  }

  input.oninput = () => {
    clearTimeout(timer);
    controller?.abort();
    const version = ++serial;
    const query = input.value.trim();
    const cacheKey = query.toLowerCase();
    draft.student = null;
    students = [];
    selected.replaceChildren();
    next.disabled = true;
    options.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    status.textContent = query.length < 3 ? 'Taip sekurang-kurangnya tiga huruf.' : 'Mencari nama…';
    if (query.length < 3) return;

    const cached = searchResults.get(cacheKey);
    if (cached && Date.now() < cached.expires) {
      renderResults(cached.students);
      return;
    }
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        const result = await api('public.search', {query}, '', {signal:controller.signal});
        if (version !== serial || !dialog.open) return;
        if (searchResults.size >= 8) searchResults.delete(searchResults.keys().next().value);
        searchResults.set(cacheKey, {students:result.students, expires:Date.now() + 30000});
        renderResults(result.students);
      } catch (e) {
        if (e.name !== 'AbortError' && version === serial && dialog.open) status.textContent = e.message;
      }
    }, 180);
  };
  options.onclick = event => {
    const button = event.target.closest('button[data-index]');
    if (!button) return;
    draft.student = students[Number(button.dataset.index)];
    input.value = draft.student.name;
    options.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    selected.innerHTML = selectedStudent();
    next.disabled = false;
    status.textContent = 'Nama dipilih.';
    next.focus();
  };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      options.querySelector('button')?.focus();
    }
  };
  options.onkeydown = e => {
    const buttons = [...options.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {e.preventDefault();buttons[Math.min(index+1,buttons.length-1)]?.focus();}
    if (e.key === 'ArrowUp') {e.preventDefault();if(index<=0)input.focus();else buttons[index-1]?.focus();}
    if (e.key === 'Escape') {e.stopPropagation();input.focus();}
  };
  const showClosed = result => {
    if (result?.settings.registrationOpen !== false || !dialog.open || !input.isConnected) return;
    showDialog(panel('Kita jumpa sebentar lagi.','Pendaftaran belum dibuka. Nantikan makluman rasmi pihak sekolah.','<div class="flow-actions"><button class="button button-navy" id="not-open-close">KEMBALI KE LAMAN UTAMA</button></div>'));
    $('#not-open-close').onclick = closeDialog;
  };
  openingCheck?.then(({result}) => {if (!busy) showClosed(result);});
  next.onclick = () => run(async () => {
    draft.website = $('#website').value;
    if (!draft.student) return;
    if (openingCheck) {
      const check = await openingCheck;
      if (check.error) openingCheck = refreshPublic().then(result => ({result}), error => ({error}));
      const {result, error} = check.error ? await openingCheck : check;
      if (error) throw error;
      if (!result.settings.registrationOpen) {showClosed(result);return;}
    }
    const result = await api('public.lookup',{studentId:draft.student.id,website:draft.website||''});
    if (result.registered) showPhoneVerification();
    else if (returning) showNotRegistered();
    else {
      if (!official) await refreshPublic();
      showGuardians(false);
    }
  }, 'Sedang menyemak pendaftaran murid…');
}
function selectedStudent(){return draft?.student?`<div class="selected-student"><strong>${E(draft.student.name)}</strong>Kelas ${E(draft.student.className)}</div>`:'';}
function guardianFields(list){return list.map((g,i)=>`<section class="guardian-row"><h3>WARIS ${i+1}</h3><button type="button" class="guardian-remove" data-remove="${i}">Buang waris</button><label class="field"><span>Nama waris ${i+1}</span><input data-guardian-name="${i}" autocomplete="name" maxlength="100" value="${E(g.name)}" required></label><label class="field"><span>Nombor telefon waris ${i+1} <small>(pilihan; nombor utama digunakan jika kosong)</small></span><input data-guardian-phone="${i}" type="tel" autocomplete="tel" value="${E(g.phone||'')}" placeholder="0123456789"></label></section>`).join('');}
function readGuardians(){content.querySelectorAll('[data-guardian-name]').forEach(el=>{draft.guardians[Number(el.dataset.guardianName)].name=el.value;});content.querySelectorAll('[data-guardian-phone]').forEach(el=>{draft.guardians[Number(el.dataset.guardianPhone)].phone=el.value;});const phone=$('#contact-phone');if(phone)draft.contactPhone=phone.value;}
function validateContacts(){draft.contactPhone=formatPhone(draft.contactPhone);if(!/^0[1-9]\d{7,9}$/.test(draft.contactPhone))throw new Error('Masukkan nombor telefon yang sah, contohnya 0189044630.');for(const g of draft.guardians){g.phone=formatPhone(g.phone);if(g.phone&&!/^0[1-9]\d{7,9}$/.test(g.phone))throw new Error('Semak nombor telefon waris. Contoh: 0189044630.');if(g.name.trim().length<2)throw new Error('Lengkapkan nama setiap waris yang hadir.');}}
function showGuardians(editing){
  const q=official.quota,max=official.settings.maxGuardians;
  showDialog(panel(editing?'Raikan bersama keluarga.':'Siapa yang akan turut hadir?','Murid tidak menggunakan kuota tempat ibu bapa. Setiap waris yang hadir dikenakan RM30.',`${selectedStudent()}<p class="info-note" id="guardian-quota">${q.available} tempat ibu bapa masih tersedia. Tempahan disimpan selepas pendaftaran diterima.</p><p class="field-label">Adakah ibu bapa atau waris akan turut hadir?</p><div class="choice-row"><button type="button" id="attend-yes" class="${draft.attending?'selected':''}" aria-pressed="${draft.attending}">Ya, saya akan hadir</button><button type="button" id="attend-no" class="${!draft.attending?'selected':''}" aria-pressed="${!draft.attending}">Tidak, murid sahaja</button></div><label class="field"><span>Nombor telefon utama untuk dihubungi</span><input id="contact-phone" type="tel" autocomplete="tel" required placeholder="0123456789" value="${E(draft.contactPhone)}"><small>Wajib diisi walaupun murid hadir tanpa waris. Contoh: 0189044630. Ruang, sengkang dan +60 dikemaskan secara automatik.</small></label><div id="guardian-list">${draft.attending?guardianFields(draft.guardians):''}</div>${draft.attending?`<button type="button" class="add-guardian" id="add-guardian" ${draft.guardians.length>=max?'disabled':''}>+ Tambah waris</button><p class="quiet-note">Had borang semasa: ${max} waris bagi setiap murid, tertakluk kepada baki kuota.</p>`:''}${editing&&currentRegistration&&!currentRegistration.seatsHeld&&draft.guardians.length?'<label class="field inline-check"><input type="checkbox" id="reserve-again"><span>Tempahan saya telah dilepaskan. Saya mahu menempah semula tempat waris, tertakluk kepada kuota.</span></label>':''}<div class="flow-actions"><button class="button button-plain" id="guardians-back">KEMBALI</button><button class="button button-navy" id="guardians-next">${editing?'SEMAK PERUBAHAN':'SETERUSNYA'} <span aria-hidden="true">→</span></button></div>`,editing?0:2));
  $('#attend-yes').onclick=()=>{readGuardians();draft.attending=true;if(!draft.guardians.length)draft.guardians.push({name:'',phone:''});showGuardians(editing);};
  $('#attend-no').onclick=()=>{readGuardians();draft.attending=false;draft.guardians=[];showGuardians(editing);};
  $('#add-guardian')?.addEventListener('click',()=>{readGuardians();if(draft.guardians.length<max){draft.guardians.push({name:'',phone:''});showGuardians(editing);content.querySelector('[data-guardian-name="'+(draft.guardians.length-1)+'"]')?.focus();}});
  content.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{readGuardians();draft.guardians.splice(Number(b.dataset.remove),1);if(!draft.guardians.length)draft.attending=false;showGuardians(editing);});
  $('#guardians-back').onclick=()=>{readGuardians();editing?showProfile():showStudent();};
  $('#guardians-next').onclick=()=>run(async()=>{readGuardians();validateContacts();draft.reserveSeats=!!$('#reserve-again')?.checked;await refreshPublic();showSummary(editing);});
}
function deadlineLabel(){return new Date((official?.settings.paymentDeadline||landingDefaults.paymentDeadline)+'T00:00:00+08:00').toLocaleDateString('ms-MY',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kuala_Lumpur'});}
function feeList(editing){const n=draft.guardians.length,total=official.settings.studentFeeCents+n*official.settings.guardianFeeCents,verified=editing?currentRegistration.verifiedCents:0;return `<ul class="summary-list"><li><span>Sumbangan penyertaan murid</span><strong>${money(official.settings.studentFeeCents)}</strong></li><li><span>Waris: ${n} × ${money(official.settings.guardianFeeCents)}</span><strong>${money(n*official.settings.guardianFeeCents)}</strong></li><li class="total"><span>Jumlah</span><strong>${money(total)}</strong></li>${editing?`<li><span>Bayaran telah disahkan</span><strong>${money(verified)}</strong></li><li><span>Baki perlu dibayar</span><strong>${money(Math.max(0,total-verified))}</strong></li>`:''}</ul>`;}
function bankDetails(){const s=official.settings;return s.bankName&&s.accountHolder&&s.accountNumber?`<div class="bank-block"><p class="eyebrow">MAKLUMAT AKAUN PIBG</p><p class="bank-help">Belum membuat bayaran? Gunakan akaun di bawah, kemudian muat naik resit pada ruangan selepas ini.</p><p>${E(s.bankName)}</p><p>${E(s.accountHolder)}</p><p><strong>${E(s.accountNumber)}</strong> <button type="button" class="copy-button" data-copy="${E(s.accountNumber)}">Salin nombor akaun</button></p><p>Rujukan transaksi wajib:<br><strong>${E(s.bankReference)}</strong> <button type="button" class="copy-button" data-copy="${E(s.bankReference)}">Salin rujukan</button></p>${s.bankQrAsset&&/^assets\/[a-zA-Z0-9/_\-.]+$/.test(s.bankQrAsset)?`<img src="${E(s.bankQrAsset)}" alt="QR bayaran rasmi PIBG" width="200">`:''}</div>`:'<p class="info-note">Maklumat bank rasmi belum tersedia. Jangan membuat bayaran ke akaun lain.</p>';}
function bindCopies(){content.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);toast('Berjaya disalin.');}catch{message('Sila salin maklumat secara manual.');}});}
function showSummary(editing){
  const total=official.settings.studentFeeCents+draft.guardians.length*official.settings.guardianFeeCents;
  showDialog(panel(editing?'Semak perubahan anda.':'Satu hari penuh kenangan.','Semak nama, waris dan jumlah sebelum mengesahkan.',`${selectedStudent()}${draft.guardians.length?`<p class="quiet-note">Waris: ${draft.guardians.map(g=>E(g.name)).join(' · ')}</p>`:'<p class="quiet-note">Murid sahaja, tanpa waris.</p>'}${feeList(editing)}${editing?`<p class="info-note">Bayaran terdahulu dikekalkan. Jika ada lebihan selepas waris dibuang, urus setia akan menyemaknya; tiada bayaran balik automatik.</p><div class="flow-actions"><button class="button button-plain" id="summary-back">KEMBALI</button><button class="button button-navy" id="save-update">SIMPAN PERUBAHAN</button></div>`:`${bankDetails()}<p class="info-note">Pendaftaran menyimpan tempat sementara. Pengesahan akhir selepas bayaran disemak. Tarikh akhir: <strong>${E(deadlineLabel())}.</strong></p><label class="field"><span>Resit pembayaran <small>(PNG, JPG atau PDF, maksimum 5 MB)</small></span><input id="initial-receipt" type="file" accept="image/png,image/jpeg,application/pdf"></label><label class="field"><span>Amaun dalam resit (RM)</span><input id="initial-amount" type="number" inputmode="decimal" step="0.01" min="0.01" value="${(total/100).toFixed(2)}"></label><div class="payment-options"><button class="button button-navy" id="save-with-receipt">SAHKAN & MUAT NAIK RESIT</button><button class="button button-plain" id="save-later">SAHKAN & MUAT NAIK KEMUDIAN</button><button class="text-button" id="summary-back">Kembali dan semak maklumat</button></div>`}`,editing?0:3));bindCopies();
  $('#summary-back').onclick=()=>{if(draft.saved){showProfile();return;}showGuardians(editing);};
  if(editing){$('#save-update').onclick=()=>run(async()=>{await refreshPublic();const result=await api('parent.update',{contactPhone:draft.contactPhone,guardians:draft.guardians,idempotencyKey:draft.updateKey,reserveSeats:draft.reserveSeats},sessionToken);currentRegistration=result.registration;draft.updateKey=key();showProfile();toast('Maklumat berjaya dikemas kini.');refreshPublic({afterWrite:true}).catch(()=>{});}, 'Sedang menyimpan perubahan…');return;}
  $('#save-with-receipt').onclick=()=>saveRegistration(true);
  $('#save-later').onclick=()=>saveRegistration(false);
}
async function saveRegistration(withReceipt){await run(async()=>{
  let file,payload;
  if(withReceipt){file=$('#initial-receipt').files[0];payload=await receiptPayload(file,Math.round(Number($('#initial-amount').value)*100),draft.receiptKey);}
  await refreshPublic();
  if(!draft.saved){const result=await api('public.register',{studentId:draft.student.id,contactPhone:draft.contactPhone,guardians:draft.guardians,idempotencyKey:draft.idempotencyKey,website:draft.website||''});currentRegistration=result.registration;sessionToken=result.sessionToken;draft.saved=true;success={registration:result.registration,withReceipt:false};}
  if(withReceipt){try{const result=await api('parent.receipt',payload,sessionToken);currentRegistration=result.registration;success.registration=result.registration;success.withReceipt=true;}catch(e){message('Pendaftaran sudah disimpan. Resit belum diterima: '+e.message+' Cuba muat naik lagi, atau pilih muat naik kemudian.');return;}}
  showSuccess();
  refreshPublic({afterWrite:true}).catch(()=>{});
}, withReceipt ? 'Sedang menyimpan pendaftaran dan memuat naik resit…' : 'Sedang menyimpan pendaftaran…');}
function showSuccess(){
  const title=success.withReceipt?'Resit berjaya diterima!':'Pendaftaran berjaya direkodkan!';
  const lead=success.withReceipt?'Terima kasih! Bukti pembayaran anda telah diterima dan akan disemak oleh pihak urus setia. Sekiranya terdapat sebarang isu, kami akan menghubungi anda melalui nombor telefon yang didaftarkan.':'Kehadiran anda telah didaftarkan. Pengesahan akhir tempat adalah tertakluk kepada pembayaran. Sila muat naik resit sebelum tarikh akhir yang ditetapkan.';
  showDialog(panel(title,lead,`<div class="success-panel">${selectedStudent()}<p>Untuk kemas kini atau muat naik resit kemudian, pilih <strong>Semak / Kemaskini</strong> di laman utama, cari nama anak dan sahkan nombor telefon utama yang didaftarkan.</p><p class="info-note">${currentRegistration.guardians.length} tempat waris disimpan sementara. Muat naik resit tidak bermaksud bayaran telah disahkan.</p><div class="flow-actions"><button class="button button-navy" id="success-continue">TERUSKAN KE PANDUAN PAKAIAN</button></div></div>`));
  $('#success-continue').onclick=()=>showGuide(true);
}
async function showLogin(){
  success=null;sessionToken='';currentRegistration=null;
  draft={student:null,contactPhone:'',guardians:[],attending:false,idempotencyKey:key(),receiptKey:key(),updateKey:key(),saved:false};
  showStudent(true);
}
function showPhoneVerification(){
  showDialog(panel('Sahkan nombor telefon.','Masukkan nombor telefon utama yang digunakan semasa mendaftar untuk membuka rekod anak.',`${selectedStudent()}<form id="verify-phone-form"><label class="field"><span>Nombor telefon yang didaftarkan</span><input id="verify-phone" type="tel" autocomplete="tel" placeholder="0189044630" required><small>Nombor sahaja, tanpa ruang atau sengkang. Format akan dikemaskan secara automatik.</small></label><div class="flow-actions"><button type="button" class="button button-plain" id="phone-back">CARI NAMA LAIN</button><button type="submit" class="button button-navy">BUKA PENDAFTARAN</button></div></form>`));
  $('#phone-back').onclick=()=>showStudent(true);
  $('#verify-phone-form').onsubmit=e=>{e.preventDefault();run(async()=>{const contactPhone=formatPhone($('#verify-phone').value);if(!/^0[1-9]\d{7,9}$/.test(contactPhone))throw new Error('Masukkan nombor telefon yang sah, contohnya 0189044630.');const result=await api('auth.login',{studentId:draft.student.id,contactPhone});sessionToken=result.sessionToken;currentRegistration=result.registration;if(!official)await refreshPublic();showProfile();if(accessIntent==='pass'&&currentRegistration.passEligible)await showPass();}, 'Sedang menyemak nombor telefon…');};
}
function showNotRegistered(){
  const closed = eventPresentation(official?.settings || landingDefaults).closed;
  showDialog(panel('Anak anda belum berdaftar.',closed ? 'Pendaftaran graduasi telah ditutup. Hubungi Urus Setia untuk bantuan.' : 'Nama telah dijumpai dalam senarai murid, tetapi pendaftaran graduasi belum dibuat.',`${selectedStudent()}<div class="flow-actions"><button class="button button-plain" id="search-again">CARI NAMA LAIN</button>${closed ? '<a class="button button-navy" href="https://t.me/muhaiminrahim" target="_blank" rel="noopener">HUBUNGI URUS SETIA</a>' : '<button class="button button-navy" id="register-selected">DAFTAR SEKARANG</button>'}</div>`));
  $('#search-again').onclick=()=>showStudent(true);
  $('#register-selected')?.addEventListener('click',()=>run(async()=>{
    await refreshPublic();
    if(!official.settings.registrationOpen)throw new Error('Pendaftaran telah ditutup. Sila hubungi Urus Setia.');
    showGuardians(false);
  }));
}
function history(r){return `<section class="payment-history"><h3>Sejarah bayaran</h3>${r.payments.length?r.payments.map(p=>`<div class="history-row"><span>${money(p.amountCents)}<br><small>${new Date(p.createdAt).toLocaleDateString('ms-MY')}</small></span><span class="status-pill ${p.status.toLowerCase()}">${labels[p.status]||E(p.status)}</span></div>${p.reviewNote?`<p class="quiet-note">Catatan urus setia: ${E(p.reviewNote)}</p>`:''}`).join(''):'<p class="quiet-note">Belum ada resit diterima.</p>'}</section>`;}
function paymentConfirmation(r) {
  if (r.verifiedCents <= 0 || r.outstandingCents > 0) {
    return '<p class="info-note">QR Kehadiran akan tersedia selepas bayaran penuh disahkan oleh urus setia.</p>';
  }
  const detail = r.passEligible
    ? 'Jumpa di majlis graduasi. Tunjukkan QR kehadiran kepada Urus Setia di pintu masuk.'
    : 'Hubungi Urus Setia untuk semakan status pas kehadiran anda.';
  return `<section class="payment-confirmation" aria-labelledby="payment-confirmation-title">
    <span class="payment-confirmation-mark" aria-hidden="true">✓</span>
    <h3 id="payment-confirmation-title">Tahniah, bayaran penuh telah disahkan!</h3>
    <p>${detail}</p>
    ${r.passEligible ? '<button class="button button-navy" id="open-pass">LIHAT QR KEHADIRAN</button>' : ''}
  </section>`;
}
function showProfile(){
  const r=currentRegistration;success=null;
  showDialog(panel('Pendaftaran anda.','Semak bayaran, kemas kini waris atau muat naik resit di sini.',`<div class="return-heading"><h3>${E(r.student.name)}</h3><span class="class-badge">Kelas ${E(r.student.className)}</span></div><section id="diet-panel" class="diet-panel" aria-label="Pilihan hidangan keluarga"><h3>Hidangan vegetarian</h3><p role="status">Sedang memuatkan pilihan hidangan…</p></section>${paymentConfirmation(r)}<div id="seating-panel" role="status">Sedang memuatkan penempatan meja…</div>${!r.seatsHeld&&r.guardians.length?'<p class="form-message">Tempahan waris telah dilepaskan oleh urus setia. Tempahan semula tertakluk kepada baki kuota.</p>':''}<ul class="summary-list"><li><span>Waris</span><strong>${r.guardians.length} orang</strong></li><li><span>Jumlah pakej</span><strong>${money(r.totalCents)}</strong></li><li><span>Bayaran disahkan</span><strong>${money(r.verifiedCents)}</strong></li><li class="total"><span>Baki bayaran</span><strong>${money(r.outstandingCents)}</strong></li></ul>${r.overpaymentCents?`<p class="info-note">Lebihan ${money(r.overpaymentCents)} akan disemak urus setia. Tiada bayaran balik automatik.</p>`:''}<button class="add-guardian" id="edit-registration">Kemaskini waris / nombor telefon</button>${bankDetails()}${history(r)}<p class="info-note">Rujukan transaksi bank: <strong>${E(official.settings.bankReference)}</strong>. Bayar baki yang belum dijelaskan sahaja.</p><label class="field"><span>Resit bayaran tambahan atau terdahulu</span><input id="return-receipt" type="file" accept="image/png,image/jpeg,application/pdf"></label><label class="field"><span>Amaun dalam resit ini (RM)</span><input id="return-amount" type="number" inputmode="decimal" min="0.01" step="0.01" value="${(r.outstandingCents/100).toFixed(2)}"></label><div class="payment-options"><button class="button button-navy" id="return-upload">MUAT NAIK RESIT</button><button class="button button-plain" id="return-guide">PANDUAN PAKAIAN MAJLIS</button></div>`));bindCopies();
  loadDiet(r);
  loadSeating(r);
  $('#open-pass')?.addEventListener('click',()=>run(showPass, 'Sedang menyediakan QR kehadiran…'));
  $('#edit-registration').onclick=()=>{draft={student:r.student,contactPhone:r.contactPhone,guardians:r.guardians.map(g=>({...g})),attending:r.guardians.length>0,updateKey:key(),reserveSeats:false};showGuardians(true);};
  let receiptKey=key();$('#return-upload').onclick=()=>run(async()=>{const payload=await receiptPayload($('#return-receipt').files[0],Math.round(Number($('#return-amount').value)*100),receiptKey);const result=await api('parent.receipt',payload,sessionToken);currentRegistration=result.registration;receiptKey=key();showDialog(panel('Resit berjaya diterima!','Terima kasih! Bukti pembayaran anda akan disemak oleh pihak urus setia.',`<p class="info-note">Muat naik resit tidak mengubah kuota atau mengesahkan bayaran secara automatik.</p><div class="flow-actions"><button class="button button-navy" id="receipt-continue">TERUSKAN KE PANDUAN PAKAIAN</button></div>`));$('#receipt-continue').onclick=()=>showGuide(true);refreshPublic({afterWrite:true}).catch(()=>{});}, 'Sedang memuat naik resit…');
  $('#return-guide').onclick=()=>showGuide(false);
}
async function loadSeating(registration) {
  const target=$('#seating-panel');
  try {
    const {seating}=await api('parent.get',{section:'seating'},sessionToken);
    if(target?.isConnected&&currentRegistration?.id===registration.id)target.innerHTML=seatingCard(seating);
  } catch(e) {
    if(!target?.isConnected)return;
    target.innerHTML='<p>Penempatan meja belum dapat dimuatkan.</p><button type="button" class="text-link" id="seating-retry">Cuba semula</button>';
    $('#seating-retry').onclick=()=>loadSeating(registration);
  }
}
async function loadDiet(registration) {
  const target = $('#diet-panel');
  try {
    const {diet} = await api('parent.get', {section:'mealPreferences'}, sessionToken);
    if (target?.isConnected && currentRegistration?.id === registration.id) renderDiet(target, diet);
  } catch (e) {
    if (!target?.isConnected) return;
    target.innerHTML = `<h3>Hidangan vegetarian</h3><p role="alert">${E(e.message)}</p><button type="button" class="text-link" id="diet-retry">Cuba semula pilihan hidangan</button>`;
    $('#diet-retry').onclick = () => loadDiet(registration);
  }
}
function renderDiet(target, diet, justSaved = false) {
  const status = !diet.answered ? (diet.closed ? 'Tiada maklum balas diterima. Dianggap tiada keperluan vegetarian.' : 'Belum dijawab — mohon beri maklum balas.')
    : diet.vegetarianCount ? `${diet.vegetarianCount} hidangan vegetarian telah direkodkan.` : 'Direkodkan: tiada keperluan hidangan vegetarian.';
  target.innerHTML = `<p class="eyebrow">PERSEDIAAN JAMUAN</p><h3>Hidangan vegetarian untuk keluarga anda</h3>
    <p>Adakah graduan atau tetamu berdaftar memerlukan hidangan vegetarian?</p>
    <p class="diet-status" role="status">${justSaved ? 'Jawapan berjaya disimpan. ' : ''}${E(status)}</p>
    ${diet.needsReview ? '<p class="info-note">Senarai ahli keluarga telah berubah selepas jawapan disimpan. Sila semak semula pilihan hidangan.</p>' : ''}
    <p class="quiet-note">Jawab sebelum <strong>29 November 2026, jam 12.00 tengah hari</strong>. Jika tiada maklum balas, kami menganggap tiada keperluan vegetarian.</p>
    <form id="diet-form"><fieldset ${diet.closed ? 'disabled' : ''}><legend class="visually-hidden">Pilihan hidangan vegetarian</legend>
      <div class="diet-choices"><label><input type="radio" name="diet-choice" value="NONE" ${diet.choice === 'NONE' ? 'checked' : ''} required> Tiada</label>
      <label><input type="radio" name="diet-choice" value="VEGETARIAN" ${diet.choice === 'VEGETARIAN' ? 'checked' : ''} required> Ya, ada yang memerlukan</label></div>
      <div id="diet-members" ${diet.choice === 'VEGETARIAN' ? '' : 'hidden'}><p><strong>Tandakan nama yang memerlukan vegetarian:</strong></p>
      ${diet.people.map(p => `<label class="diet-person"><input type="checkbox" name="diet-person" value="${E(p.id)}" ${diet.personIds.includes(p.id) ? 'checked' : ''}><span>${E(p.name)}<small>${E(p.role)}</small></span></label>`).join('')}</div>
      ${diet.closed ? '' : '<button type="submit" class="button button-navy">SIMPAN PILIHAN HIDANGAN</button>'}
    </fieldset></form>${diet.closed ? '<p class="quiet-note">Tempoh maklum balas telah tamat. Untuk pembetulan, sila hubungi urus setia.</p>' : ''}`;
  const form = target.querySelector('form');
  form.onchange = () => {target.querySelector('#diet-members').hidden = form.elements['diet-choice'].value !== 'VEGETARIAN';};
  form.onsubmit = e => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    run(async () => {
      const choice = form.elements['diet-choice'].value;
      const personIds = choice === 'NONE' ? [] : [...form.querySelectorAll('[name="diet-person"]:checked')].map(el => el.value);
      if (choice === 'VEGETARIAN' && !personIds.length) throw new Error('Tandakan sekurang-kurangnya seorang yang memerlukan hidangan vegetarian.');
      const {diet: saved} = await api('parent.update', {section:'mealPreferences',choice,personIds}, sessionToken);
      renderDiet(target, saved, true);
      toast('Pilihan hidangan berjaya disimpan.');
    }, 'Sedang menyimpan pilihan hidangan…');
  };
}
async function showPass(){
  const [{pass}, {drawPassQR}] = await Promise.all([api('parent.pass',{},sessionToken), import('./qr-display.js')]);
  if(!pass.available){await refreshPublic();throw new Error('QR belum tersedia. Bayaran penuh perlu disahkan oleh urus setia.');}
  showDialog(panel('QR Kehadiran.','Satu QR untuk murid bersama semua waris dalam pendaftaran ini.',`<section class="pass-card"><p class="eyebrow">PAS GRADUASI · 2 DISEMBER 2026</p><h3>${E(pass.student.name)}</h3><p>Kelas ${E(pass.student.className)} · ${pass.guardianCount} waris · ${pass.partySize} orang keseluruhan</p><canvas id="attendance-qr" aria-label="QR Kehadiran rasmi graduasi"></canvas><p class="pass-status ${pass.attendance?'used':''}">${pass.checkedInCount?(pass.remainingCount===0?'SEMUA SUDAH HADIR':pass.checkedInCount+' DARIPADA '+pass.partySize+' SUDAH HADIR'):'BAYARAN PENUH DISAHKAN'}</p><p>${E(pass.venue)}</p>${seatingCard(pass.seating)}<p class="quiet-note">Tunjukkan QR ini kepada petugas di pintu masuk. Simpan untuk kegunaan keluarga sendiri.</p></section><div class="payment-options"><a class="button button-navy" id="save-pass" download="TWY2026-QR-Kehadiran.png">SIMPAN QR</a><button class="button button-plain" id="pass-back">KEMBALI KE PENDAFTARAN</button></div>`));
  const canvas=$('#attendance-qr');drawPassQR(canvas,pass.code);$('#save-pass').href=canvas.toDataURL('image/png');$('#pass-back').onclick=showProfile;
}
const guideData={students:[
  ['Smart casual berkolar','Kemeja berkolar dan seluar panjang. Jubah ungu dipakai di atas pakaian yang selesa.'],
  ['Smart casual yang sopan','Blouse dan seluar yang kemas, selesa dan bersesuaian untuk majlis sekolah.'],
  ['Baju Melayu','Pakaian kebangsaan yang kemas. Elakkan aksesori besar yang mengganggu jubah.'],
  ['Baju Kurung','Pakaian tradisional yang selesa dipakai di bawah jubah graduasi.']
],guardians:[
  ['Kemas tanpa blazer','Kemeja berkolar dengan seluar panjang sudah bersesuaian.'],
  ['Blazer sebagai pilihan','Kemeja dan blazer untuk yang selesa. Blazer serta tali leher tidak diwajibkan.'],
  ['Blouse & seluar','Pilihan smart casual yang sopan, kemas dan selesa.'],
  ['Blouse dengan blazer','Lapisan tambahan mengikut keselesaan; bukan syarat wajib.'],
  ['Baju Kurung','Pakaian tradisional yang kemas juga sesuai untuk suasana majlis.']
]};
function showGuide(afterRegistration=false){guideReturn=afterRegistration;renderGuide();}
function renderGuide(){
  const cards=guideData[guideGroup];showDialog(`<div class="guide-panel">${miniLogo()}<p class="step-label">PANDUAN PAKAIAN MAJLIS</p><h2 id="flow-title">Dressed for <br><em>Our Big Day</em></h2><p class="guide-intro">Untuk keselesaan dan kelancaran majlis, berikut ialah panduan pakaian buat murid serta ibu bapa dan waris yang hadir.</p><div class="guide-tabs" role="tablist" aria-label="Panduan pakaian"><button role="tab" id="guide-students" aria-selected="${guideGroup==='students'}" class="${guideGroup==='students'?'active':''}">Murid Tahun 6</button><button role="tab" id="guide-guardians" aria-selected="${guideGroup==='guardians'}" class="${guideGroup==='guardians'?'active':''}">Ibu Bapa & Waris</button></div><div class="character-grid" aria-label="Semua contoh pakaian">${cards.map(([title,description],i)=>`<article class="character-card"><img src="assets/${guideGroup}-${i+1}.webp" alt="${E(title)}: ${E(description)}" loading="lazy"><h3>${title}</h3><p>${description}</p></article>`).join('')}</div><p class="quiet-note">Semua contoh ditunjukkan di atas. Ilustrasi ialah cadangan gaya, bukan warna pakaian wajib.</p><div class="guide-reminder">${guideGroup==='students'?'<strong>Murid Tahun 6:</strong> Smart casual atau pakaian kebangsaan/tradisional yang kemas dan selesa di bawah jubah ungu. Pakaian tradisional lain yang bersesuaian juga dialu-alukan. Elakkan pakaian terlalu tebal atau aksesori besar.':'<strong>Ibu Bapa & Waris — Smart Casual:</strong> Berpakaian kemas dan selesa. Kemeja, polo berkolar, blouse, Baju Kurung atau pakaian tradisional yang bersesuaian amat digalakkan. <strong>Blazer ialah pilihan, bukan kewajipan.</strong> Tiada warna, jenama atau sut formal diwajibkan.'}</div><div class="guide-done"><button class="button button-navy" id="guide-done">${guideReturn?'SELESAI / KEMBALI KE LAMAN UTAMA':currentRegistration?'KEMBALI KE PENDAFTARAN':'KEMBALI KE LAMAN UTAMA'}</button></div></div>`);
  $('#guide-students').onclick=()=>{guideGroup='students';renderGuide();};$('#guide-guardians').onclick=()=>{guideGroup='guardians';renderGuide();};$('#guide-done').onclick=()=>{if(guideReturn){success=null;guideReturn=false;closeDialog();}else if(currentRegistration)showProfile();else closeDialog();};
}
function showPrivacy(){showDialog(panel('Privasi pendaftaran.','Maklumat keluarga digunakan untuk urusan graduasi sahaja.',`<div class="privacy-text"><p>Nama murid dan kelas dirujuk daripada senarai rasmi sekolah. Nama waris, nombor telefon dan resit digunakan untuk pendaftaran, pengurusan tempat serta semakan bayaran.</p><p>Resit disimpan dalam folder terhad kepada urus setia. Senarai penuh murid dan fail resit tidak dimasukkan ke kod laman awam.</p><p>Pilih nama dan kelas anak, kemudian sahkan nombor telefon utama yang didaftarkan untuk membuka rekod. Nombor rujukan dan kod akses tidak diperlukan. Fail resit asal hanya boleh dibuka oleh urus setia. Urus setia tidak memerlukan kata laluan bank atau kod OTP perbankan anda.</p><p>Hubungi urus setia sekolah untuk pembetulan maklumat atau pertanyaan tentang penyimpanan rekod.</p></div><div class="flow-actions"><button class="button button-navy" id="privacy-close">FAHAM</button></div>`));$('#privacy-close').onclick=closeDialog;}
