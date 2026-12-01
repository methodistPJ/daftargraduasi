import {seatingCard} from './seating.js';
import { cashReceiptFile } from './cash-receipt.js';
import {receiptStatus,prioritizePendingReceipts} from './receipt-status.js';
import {pending} from './pending.js';
import {bindPhoneInputs} from './phone.js';
import {api,config,money,escapeHTML as E,key,receiptPayload,downloadText} from './api.js';
const $=s=>document.querySelector(s);let token='',data=null,currentTab='attendance',filterText='',filterClass='',filterPayment='',selected=null;const dialog=$('#admin-dialog'),body=$('#admin-dialog-content');
const notice=msg=>{const el=$('#admin-toast');el.textContent=msg;el.hidden=false;setTimeout(()=>el.hidden=true,4000);};
function error(msg){let el=document.querySelector('.admin-message');if(!el){el=document.createElement('p');el.className='admin-message';el.setAttribute('role','alert');(dialog.open?body:$('#admin-main')).prepend(el);}el.textContent=msg;}
let performing = false;
async function perform(task, feedback = 'Sedang memproses…', {canClose = false} = {}) {
  if (performing) return;
  performing = true;
  document.querySelectorAll('.admin-message').forEach(e => e.remove());
  const region = dialog.open ? body : $('#admin-main');
  const status = dialog.open ? $('#admin-dialog-status') : $('#admin-page-status');
  const close = $('#admin-close');
  close.disabled = dialog.open && !canClose;
  const done = pending(region, status, feedback);
  try {
    await task();
  } catch (e) {
    error(e.message);
  } finally {
    done();
    close.disabled = false;
    performing = false;
  }
}
dialog.addEventListener('cancel', e => {if ($('#admin-close').disabled) e.preventDefault();});
let cameraControls=null,scannerEpoch=0;
function stopScanner(){scannerEpoch++;cameraControls?.stop();cameraControls=null;const video=$('#scan-video');video?.srcObject?.getTracks().forEach(t=>t.stop());}
dialog.addEventListener('close',stopScanner);
function open(html){stopScanner();body.innerHTML=`<div class="flow-panel admin-detail">${html}</div>`;bindPhoneInputs(body);if(!dialog.open)dialog.showModal();dialog.scrollTop=0;setTimeout(()=>{const h=$('#admin-dialog-title');if(h){h.tabIndex=-1;h.focus();}},0);}
$('#admin-close').onclick=()=>dialog.close();$('#admin-logout').onclick=()=>{token='';location.reload();};
if(config.preview){$('#preview-banner').hidden=false;$('#preview-login').hidden=false;$('#preview-login').onclick=()=>perform(async()=>{const response=await fetch('/api/dev/admin-token',{method:'POST'});const r=await response.json();token=r.token;await load();}, 'Sedang membuka dashboard…');}
else if(config.googleClientId){const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=()=>{google.accounts.id.initialize({client_id:config.googleClientId,callback:async r=>{token=r.credential;await perform(load, 'Sedang membuka dashboard…');}});google.accounts.id.renderButton($('#google-signin'),{theme:'outline',size:'large',text:'signin_with'});};s.onerror=()=>{$('#login-status').textContent='Log masuk Google tidak dapat dimuatkan. Sila cuba semula.';};document.head.append(s);}
else $('#login-status').textContent='Akses Google urus setia sedang dikonfigurasi. Tiada kata laluan awam digunakan.';
async function load(){data=await api('admin.dashboard',{},token);$('#admin-logout').hidden=false;$('#admin-identity').textContent=config.preview?'Urus setia · ujian':'Akaun urus setia';render();}
const stat=(label,value,note='')=>`<article class="admin-stat"><span>${label}</span><strong>${value}</strong>${note?`<small>${note}</small>`:''}</article>`;
function render(){const q=data.quota;$('#admin-main').innerHTML=`<div class="admin-shell"><div class="admin-titlebar"><div><p class="eyebrow">THE WONDER YEARS 2026 · RUANG URUS SETIA</p><h1>Setiap ketibaan,<br><em>disambut dengan senyuman.</em></h1><p>2 Disember 2026 · D’Buana Hall, Petaling Jaya</p><span class="admin-status ${data.settings.registrationOpen?'open':''}">${data.settings.registrationOpen?'Pendaftaran dibuka':'Pendaftaran ditutup'}</span></div><div class="admin-toolbar"><button id="admin-scan">CARI NAMA / DAFTAR MASUK</button><button id="admin-refresh">Muat semula</button><details class="admin-tools-more"><summary>ALAT PENGURUSAN</summary><div><button id="admin-export">Eksport CSV</button><button id="admin-backup">Backup</button><button id="admin-settings">Tetapan</button></div></details></div></div><div class="admin-stats">${stat('Kumpulan telah hadir',data.registrations.filter(r=>r.attendance).length)}${stat('Jumlah orang telah hadir',data.registrations.reduce((n,r)=>n+(r.attendance?.partySize||0),0))}${stat('Murid telah daftar',data.registeredStudents,`daripada ${data.totalStudents} murid`)}${stat('Murid belum daftar',data.unregisteredStudents.length)}${stat('Tempat waris tersedia',q.available,`Kapasiti ${q.capacity}`)}${stat('Waris disahkan',q.confirmed)}${stat('Waris tempahan sementara',q.reserved)}${stat('Resit menunggu semakan',data.receiptsAwaitingVerification)}${stat('Kutipan disahkan',money(data.verifiedCents))}${stat('Baki belum dijelaskan',money(data.outstandingCents))}</div><nav class="admin-tabs" aria-label="Paparan urus setia"><button data-tab="attendance" class="${currentTab==='attendance'?'active':''}">Kehadiran / Kaunter</button><button data-tab="registrations" class="${currentTab==='registrations'?'active':''}">Pendaftaran</button><button data-tab="unregistered" class="${currentTab==='unregistered'?'active':''}">Belum mendaftar</button><button data-tab="meals" class="${currentTab==='meals'?'active':''}">Hidangan vegetarian</button><button data-tab="audit" class="${currentTab==='audit'?'active':''}">Log audit</button></nav><div id="admin-tab-content"></div></div>`;
  const tabs = document.querySelectorAll('[data-tab]');
  tabs.forEach(button => button.onclick = () => {
    if (currentTab === button.dataset.tab) return;
    currentTab = button.dataset.tab;
    tabs.forEach(tab => tab.classList.toggle('active', tab === button));
    renderTab();
  });$('#admin-scan').onclick=()=>{currentTab='attendance';render();$('#checkin-search')?.focus();};$('#admin-refresh').onclick=()=>perform(load, 'Sedang memuat semula dashboard…');$('#admin-settings').onclick=showSettings;$('#admin-backup').onclick=()=>perform(async()=>{await api('admin.backup',{},token);notice('Backup berjaya disimpan dalam folder terhad.');await load();});$('#admin-export').onclick=()=>perform(exportCSV);renderTab();}
function renderTab(){$('#admin-main').classList.toggle('is-counter',currentTab==='attendance');const target=$('#admin-tab-content');if(currentTab==='attendance'){renderAttendanceDesk(target);return;}if(currentTab==='meals'){target.innerHTML='<p class="empty-state" role="status">Sedang memuatkan maklum balas hidangan…</p>';import('./diet-admin.js').then(m=>{if(currentTab==='meals'&&target.isConnected)return m.renderMeals(target,token,data);}).catch(e=>{if(currentTab==='meals'&&target.isConnected)target.innerHTML=`<p role="alert">${E(e.message)}</p>`;});return;}if(currentTab==='audit'){target.innerHTML=`<h2 class="admin-section-title">Jejak perubahan</h2>${data.audit.map(r=>`<article class="audit-item"><strong>${E(r.action)}</strong> · ${E(r.summary)}<small>${E(new Date(r.at).toLocaleString('ms-MY'))} · ${E(r.actor)} · ${E(r.entityId)}</small></article>`).join('')||'<p class="empty-state">Belum ada aktiviti direkodkan.</p>'}`;return;}
  const classes=[...new Set([...data.registrations.map(r=>r.student.className),...data.unregisteredStudents.map(s=>s.className)])].sort();
  target.innerHTML=`<div class="admin-filters"><input id="admin-search" type="search" placeholder="Cari nama murid atau rujukan…" value="${E(filterText)}" aria-label="Cari murid"><select id="admin-class" aria-label="Tapis kelas"><option value="">Semua kelas</option>${classes.map(c=>`<option ${c===filterClass?'selected':''}>${E(c)}</option>`).join('')}</select>${currentTab==='registrations'?`<select id="admin-payment-filter" aria-label="Tapis bayaran"><option value="">Semua bayaran</option><option value="pending" ${filterPayment==='pending'?'selected':''}>Ada resit belum disemak</option><option value="uploaded" ${filterPayment==='uploaded'?'selected':''}>Sudah muat naik resit</option><option value="none" ${filterPayment==='none'?'selected':''}>Belum muat naik resit</option><option value="outstanding" ${filterPayment==='outstanding'?'selected':''}>Masih berbaki</option><option value="paid" ${filterPayment==='paid'?'selected':''}>Selesai bayaran</option></select>`:''}</div>${currentTab==='registrations'?'<p class="receipt-list-note">Resit menunggu semakan dipaparkan dahulu. Muat naik resit belum bermakna bayaran telah disahkan.</p>':''}<div id="admin-table-results"></div>`;
  const registrations = currentTab === 'registrations';
  const records = registrations ? prioritizePendingReceipts(data.registrations) : data.unregisteredStudents;
  const targetTable = $('#admin-table-results');
  targetTable.innerHTML = `<div class="table-scroll"><table class="admin-table"><thead><tr><th>Murid</th><th>Kelas</th>${currentTab==='registrations'?'<th>Resit</th><th>Rujukan</th><th>Waris</th><th>Jumlah</th><th>Disahkan</th><th>Baki</th><th></th>':''}</tr></thead><tbody>${
    records.map(r => {
      const s = r.student || r;
      const status = registrations ? receiptStatus(r.payments) : null;
      return `<tr class="${currentTab==='registrations'&&status.pending?'has-pending-receipt':''}"><td class="student-name">${E(s.name)}</td><td>${E(s.className)}</td>${currentTab==='registrations'?`<td class="receipt-cell"><span class="receipt-badge receipt-${status.kind}">${E(status.label)}</span>${status.detail?`<small>${E(status.detail)}</small>`:''}</td><td>${E(r.reference)}</td><td>${r.guardians.length}${!r.seatsHeld?' · dilepaskan':''}</td><td class="money">${money(r.totalCents)}</td><td class="money">${money(r.verifiedCents)}</td><td class="money">${money(r.outstandingCents)}</td><td><button data-record="${E(r.id)}">${status.pending?'Semak resit':'Semak'}</button></td>`:''}</tr>`;
    }).join('')
  }</tbody></table></div><p class="empty-state" hidden>Tiada rekod sepadan.</p>`;
  const table = targetTable.querySelector('.table-scroll');
  const empty = targetTable.querySelector('.empty-state');
  const entries = [...targetTable.querySelectorAll('tbody tr')].map((row, index) => {
    const record = records[index];
    const student = record.student || record;
    return {row,record,student,searchText:(student.name + ' ' + (record.reference || '')).toLowerCase()};
  });
  let timer;
  function applyFilters() {
    clearTimeout(timer);
    if (!targetTable.isConnected) return;
    const query = filterText.trim().toLowerCase();
    let matches = 0;
    for (const {row,record,student,searchText} of entries) {
      const matchesPayment = !registrations || !filterPayment
        || filterPayment === 'pending' && record.payments.some(p => p.status === 'PENDING')
        || filterPayment === 'uploaded' && record.payments.length > 0
        || filterPayment === 'none' && record.payments.length === 0
        || filterPayment === 'outstanding' && record.outstandingCents > 0
        || filterPayment === 'paid' && record.outstandingCents === 0;
      const visible = (!filterClass || student.className === filterClass) && searchText.includes(query) && matchesPayment;
      if (row.hidden === visible) row.hidden = !visible;
      if (visible) matches++;
    }
    table.hidden = matches === 0;
    empty.hidden = matches !== 0;
  }
  $('#admin-search').oninput = e => {
    filterText = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(applyFilters, 120);
  };
  $('#admin-class').onchange = e => {filterClass = e.target.value;applyFilters();};
  $('#admin-payment-filter')?.addEventListener('change', e => {filterPayment = e.target.value;applyFilters();});
  targetTable.onclick = e => {
    const button = e.target.closest('[data-record]');
    if (button) showRecord(button.dataset.record);
  };
  applyFilters();
}
function showRecord(id){selected=data.registrations.find(r=>r.id===id);const r=selected;open(`<p class="eyebrow">${E(r.reference)}</p><h2 id="admin-dialog-title">${E(r.student.name)}</h2><p>Kelas ${E(r.student.className)} · Telefon utama ${E(r.contactPhone)}</p><ul class="summary-list"><li><span>Jumlah</span><strong>${money(r.totalCents)}</strong></li><li><span>Bayaran disahkan</span><strong>${money(r.verifiedCents)}</strong></li><li><span>Baki</span><strong>${money(r.outstandingCents)}</strong></li>${r.overpaymentCents?`<li><span>Lebihan untuk semakan</span><strong>${money(r.overpaymentCents)}</strong></li>`:''}<li><span>Tempat waris</span><strong>${r.seatsHeld?`${r.seats.confirmed} disahkan · ${r.seats.reserved} sementara`:'Telah dilepaskan'}</strong></li></ul><h3>Waris yang hadir</h3>${r.guardians.map(g=>`<p>${E(g.name)}<br><small>${E(g.phone)}</small></p>`).join('')||'<p>Murid sahaja.</p>'}<button class="add-guardian" id="admin-edit-guardians">Kemaskini waris dan telefon</button><h3>Resit & pengesahan bayaran</h3><button class="add-guardian" id="admin-add-payment">+ Rekod resit tambahan / tunai</button>${r.payments.map(p=>`<section class="review-payment"><p><strong>${money(p.amountCents)}</strong> · ${E(p.status)}<br><small>${E(new Date(p.createdAt).toLocaleString('ms-MY'))}</small></p><button class="text-link" data-view-receipt="${E(p.receiptId)}">Lihat resit asal</button>${p.status==='PENDING'?`<label class="field"><span>Amaun disahkan (RM)</span><input type="number" min="0.01" step="0.01" value="${(p.amountCents/100).toFixed(2)}" id="verified-${E(p.id)}"></label><label class="field"><span>Catatan semakan</span><input maxlength="400" id="note-${E(p.id)}" placeholder="Pilihan"></label><div class="payment-actions"><button class="verify" data-review="${E(p.id)}" data-status="VERIFIED">Sahkan bayaran</button><button data-review="${E(p.id)}" data-status="REJECTED">Minta pembetulan</button></div>`:`<p class="quiet-note">${E(p.reviewNote||'Bayaran telah disemak.')}</p>`}</section>`).join('')||'<p>Belum ada resit.</p>'}${r.seatsHeld&&r.seats.confirmed===0&&r.guardians.length?'<section class="danger-zone"><h3>Lepaskan tempahan belum bayar</h3><p>Tiada pembatalan automatik. Tindakan ini mesti berdasarkan keputusan urus setia yang telah dimaklumkan kepada keluarga.</p><label class="field"><span>Sebab pelepasan</span><input id="release-reason" minlength="5" maxlength="300" placeholder="Catatan keputusan urus setia"></label><button id="admin-release">Lepaskan tempat sementara</button></section>':''}`);
  $('#admin-add-payment').onclick=()=>recordPayment(r);
  body.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>perform(async()=>{const id=b.dataset.review,status=b.dataset.status,amount=Math.round(Number(document.getElementById('verified-'+id).value)*100),note=document.getElementById('note-'+id).value;if(!confirm(status==='VERIFIED'?'Sahkan amaun berdasarkan resit yang telah disemak?':'Tandakan resit ini untuk pembetulan?'))return;b.disabled=true;try{await api('admin.reviewPayment',{paymentId:id,status,verifiedAmountCents:amount,note},token);await load();showRecord(r.id);notice('Semakan bayaran disimpan.');}finally{b.disabled=false;}}));
  body.querySelectorAll('[data-view-receipt]').forEach(b=>b.onclick=()=>perform(()=>viewReceipt(b.dataset.viewReceipt,r.id), 'Sedang membuka resit…'));
  $('#admin-release')?.addEventListener('click',()=>perform(async()=>{const reason=$('#release-reason').value;if(reason.trim().length<5)throw new Error('Nyatakan sebab pelepasan tempat.');if(!confirm('Lepaskan semua tempat sementara untuk pendaftaran ini? Rekod dan bayaran terdahulu kekal disimpan.'))return;await api('admin.release',{registrationId:r.id,reason},token);await load();showRecord(r.id);notice('Tempat sementara dilepaskan.');}));$('#admin-edit-guardians').onclick=()=>editGuardians(r);}
function recordPayment(registration) {
  const receiptKey = key();
  let cashFile, cashValues;
  open(`<h2 id="admin-dialog-title">Rekod bayaran tambahan</h2>
    <p>${E(registration.student.name)} · ${E(registration.reference)}</p>
    <form id="admin-payment-form">
      <label class="field"><span>Jenis bayaran</span><select id="admin-payment-method">
        <option value="TRANSFER">Pindahan bank / resit tambahan</option>
        <option value="CASH">Tunai / tajaan guru</option>
      </select></label>
      <label class="field"><span>Amaun (RM)</span><input id="admin-payment-amount" type="number" min="0.01" step="0.01" required></label>
      <label class="field" id="admin-payment-file-field"><span>Resit asal (PDF, PNG atau JPG)</span><input id="admin-payment-file" type="file" accept="application/pdf,image/png,image/jpeg" required></label>
      <label class="field"><span>Catatan penerimaan / tajaan</span><textarea id="admin-payment-note" minlength="5" maxlength="400" required></textarea></label>
      <p class="info-note" id="admin-payment-info">Resit pindahan disimpan untuk semakan Urus Setia.</p>
      <button class="button button-navy" type="submit">SIMPAN REKOD BAYARAN</button>
      <button class="button button-plain" type="button" id="admin-payment-back">KEMBALI</button>
    </form>`);
  const method = $('#admin-payment-method');
  method.onchange = () => {
    const cash = method.value === 'CASH';
    $('#admin-payment-file-field').hidden = cash;
    $('#admin-payment-file').required = !cash;
    $('#admin-payment-info').textContent = cash
      ? 'Sahkan wang tunai sudah diterima sebelum menyimpan. Sistem akan menjana rekod penerimaan dan mengesahkan amaun tunai ini.'
      : 'Resit pindahan disimpan untuk semakan Urus Setia.';
  };
  $('#admin-payment-back').onclick = () => showRecord(registration.id);
  $('#admin-payment-form').onsubmit = event => {
    event.preventDefault();
    const amountCents = Math.round(Number($('#admin-payment-amount').value) * 100);
    const note = $('#admin-payment-note').value.trim();
    const kind = method.value;
    let file = $('#admin-payment-file').files[0];
    if (kind === 'CASH') {
      if (!confirm('Sahkan wang tunai ini telah diterima dan catatan penerimaan adalah betul?')) return;
      const values = JSON.stringify({amountCents,note});
      if (cashValues !== values) {
        cashFile = cashReceiptFile(registration, amountCents, note, receiptKey);
        cashValues = values;
      }
      file = cashFile;
    }
    perform(async () => {
      const payload = await receiptPayload(file, amountCents, receiptKey);
      await api('admin.reviewPayment', {...payload,recordReceipt:true,registrationId:registration.id,method:kind,note}, token);
      await load();
      showRecord(registration.id);
      notice(kind === 'CASH' ? 'Bayaran tunai direkod dan disahkan.' : 'Resit tambahan disimpan untuk semakan.');
    }, 'Sedang menyimpan rekod bayaran…');
  };
}
async function viewReceipt(id,registrationId){const r=await api('admin.receipt',{receiptId:id},token);if(!['image/png','image/jpeg','application/pdf'].includes(r.mimeType))throw new Error('Jenis fail tidak disokong.');const bytes=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(r.base64):Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:r.mimeType}));open(`<h2 id="admin-dialog-title">Resit asal</h2>${r.mimeType==='application/pdf'?'<p>PDF disediakan sebagai muat turun untuk mengelakkan kandungan aktif berjalan dalam dashboard.</p>':`<img class="receipt-preview" src="${url}" alt="Resit bayaran yang dihantar oleh ibu bapa">`}<a class="button button-navy" href="${url}" download="${E(r.fileName)}">MUAT TURUN RESIT</a><div class="flow-actions"><button class="button button-plain" id="receipt-back">KEMBALI KE REKOD</button></div>`);$('#receipt-back').onclick=()=>{URL.revokeObjectURL(url);showRecord(registrationId);};}
function editGuardians(r){let guardians=r.guardians.map(g=>({...g})),updateKey=key();const draw=()=>{open(`<h2 id="admin-dialog-title">Kemaskini waris</h2><p>${E(r.student.name)} · ${E(r.reference)}</p><label class="field"><span>Telefon utama</span><input id="admin-contact" type="tel" value="${E(r.contactPhone)}"></label>${guardians.map((g,i)=>`<section class="guardian-row"><button class="guardian-remove" data-remove-g="${i}">Buang</button><label class="field"><span>Nama waris ${i+1}</span><input data-g-name="${i}" value="${E(g.name)}"></label><label class="field"><span>Telefon</span><input data-g-phone="${i}" type="tel" value="${E(g.phone)}"></label></section>`).join('')}<button class="add-guardian" id="admin-add-g" ${guardians.length>=data.settings.maxGuardians?'disabled':''}>+ Tambah waris</button>${!r.seatsHeld?'<label class="field inline-check"><input type="checkbox" id="admin-reserve-again"><span>Tempah semula tempat yang dilepaskan, tertakluk kepada kuota.</span></label>':''}<button class="button button-navy admin-save" id="admin-save-g">SIMPAN PERUBAHAN</button>`);const read=()=>{r.contactPhone=$('#admin-contact').value;body.querySelectorAll('[data-g-name]').forEach(e=>guardians[+e.dataset.gName].name=e.value);body.querySelectorAll('[data-g-phone]').forEach(e=>guardians[+e.dataset.gPhone].phone=e.value);};$('#admin-add-g').onclick=()=>{read();guardians.push({name:'',phone:''});draw();};body.querySelectorAll('[data-remove-g]').forEach(b=>b.onclick=()=>{read();guardians.splice(+b.dataset.removeG,1);draw();});$('#admin-save-g').onclick=()=>perform(async()=>{read();await api('admin.updateRegistration',{registrationId:r.id,contactPhone:r.contactPhone,guardians,idempotencyKey:updateKey,reserveSeats:!!$('#admin-reserve-again')?.checked},token);await load();showRecord(r.id);notice('Maklumat waris disimpan.');});};draw();}
function showSettings(){const s=data.settings;open(`<h2 id="admin-dialog-title">Tetapan majlis</h2><p>Perubahan kuota tidak boleh mengurangkan tempat di bawah jumlah yang sudah dipegang.</p><form id="settings-form"><div class="settings-grid"><label class="field"><span>Tarikh akhir pembayaran / pendaftaran</span><input name="paymentDeadline" type="date" max="${E(s.eventDate)}" value="${E(s.paymentDeadline)}" required></label><label class="field"><span>Kapasiti ibu bapa</span><input name="capacity" type="number" min="0" max="1000" value="${data.quota.capacity}" required></label><label class="field"><span>Had waris dalam borang</span><input name="maxGuardians" type="number" min="1" max="100" value="${s.maxGuardians}" required></label><label class="field wide"><span>Nama bank</span><input name="bankName" value="${E(s.bankName)}"></label><label class="field wide"><span>Nama pemegang akaun PIBG</span><input name="accountHolder" value="${E(s.accountHolder)}"></label><label class="field wide"><span>Nombor akaun</span><input name="accountNumber" value="${E(s.accountNumber)}"></label><label class="field wide"><span>Rujukan transaksi bank wajib</span><input name="bankReference" value="${E(s.bankReference)}" required></label><label class="field wide"><span>Fail QR rasmi dalam assets (jika dibekalkan)</span><input name="bankQrAsset" value="${E(s.bankQrAsset)}" placeholder="assets/qr-pibg.png"></label><label class="field inline-check wide"><input name="registrationOpen" type="checkbox" ${s.registrationOpen?'checked':''}><span>Buka pendaftaran selepas bank, privasi storan dan deployment disahkan.</span></label></div><p class="info-note">Tempahan sementara dipegang sehingga bayaran disemak atau urus setia melepaskannya secara manual. Tiada tamat tempahan automatik.</p><button class="button button-navy admin-save" type="submit">SIMPAN TETAPAN</button></form><button class="add-guardian" id="admin-sync">Segerakkan senarai murid rasmi</button>`);$('#settings-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),payload=Object.fromEntries(f);payload.capacity=Number(payload.capacity);payload.maxGuardians=Number(payload.maxGuardians);payload.registrationOpen=f.has('registrationOpen');perform(async()=>{await api('admin.settings',payload,token);dialog.close();await load();notice('Tetapan disimpan.');});};$('#admin-sync').onclick=()=>perform(async()=>{const r=await api('admin.syncRoster',{},token);await load();notice(`${r.students} murid disegerakkan. Senarai asal tidak diubah.`);});}
function csvCell(value){let s=String(value??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
async function exportCSV(){const result=await api('admin.export',{},token);const header=['Rujukan','Nama murid','Kelas','Telefon','Bilangan waris','Jumlah RM','Disahkan RM','Baki RM','Status tempat','Kehadiran','Waktu hadir','Jumlah masuk'];const rows=result.rows.map(r=>[r.reference,r.student.name,r.student.className,r.contactPhone,r.guardians.length,(r.totalCents/100).toFixed(2),(r.verifiedCents/100).toFixed(2),(r.outstandingCents/100).toFixed(2),r.seatsHeld?'HELD':'RELEASED',r.attendance?(r.attendance.partySize>=1+r.guardians.length?'SEMUA HADIR':'SEBAHAGIAN HADIR'):'BELUM HADIR',r.attendance?.checkedInAt||'',r.attendance?.partySize||0]);downloadText('TWY2026-pendaftaran.csv','\ufeff'+[header,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8');notice('Eksport disediakan untuk urus setia sahaja.');}

function showScanner(){
  open(`<h2 id="admin-dialog-title">Imbas QR Kehadiran</h2><p>Satu QR untuk satu murid bersama waris. Semak maklumat sebelum sahkan hadir.</p><video id="scan-video" class="scan-video" playsinline muted hidden></video><button class="button button-navy pass-open" id="start-camera">BUKA KAMERA</button><p class="quiet-note">Kamera memerlukan izin dan sambungan internet. Anda juga boleh pilih gambar QR atau menggunakan pengimbas USB.</p><label class="field"><span>Pilih gambar QR</span><input id="scan-file" type="file" accept="image/*"></label><form id="scan-form"><label class="field"><span>Kod daripada pengimbas / tampal kod QR</span><input id="scan-code" autocomplete="off" placeholder="Imbas atau tampal kod QR rasmi"></label><button class="button button-navy" type="submit">SEMAK QR</button></form>`);
  $('#scan-form').onsubmit = e => {
    e.preventDefault();
    const code = $('#scan-code').value.trim();
    perform(() => inspectPass(code), 'Sedang menyemak QR…');
  };
  $('#scan-file').onchange = () => perform(async () => {
    const file = $('#scan-file').files[0];
    if (!file) return;
    const epoch = scannerEpoch;
    const url = URL.createObjectURL(file);
    let code;
    try {
      const {BrowserQRCodeReader} = await import('./qr-scanner.js');
      code = (await new BrowserQRCodeReader().decodeFromImageUrl(url)).getText();
    } catch {
      if (epoch !== scannerEpoch || !dialog.open) return;
      throw new Error('QR tidak dapat dibaca. Cuba gambar yang lebih jelas atau imbas semula.');
    } finally {
      URL.revokeObjectURL(url);
    }
    if (epoch === scannerEpoch && dialog.open) await inspectPass(code);
  }, 'Sedang membaca gambar QR…');
  $('#start-camera').onclick = () => perform(async () => {
    stopScanner();
    const video = $('#scan-video');
    const epoch = scannerEpoch;
    let earlyCode, cameraReady = false;
    try {
      const {BrowserQRCodeReader} = await import('./qr-scanner.js');
      if (epoch !== scannerEpoch || !dialog.open) return;
      video.hidden = false;
      const controls = await new BrowserQRCodeReader().decodeFromConstraints(
        {video:{facingMode:'environment'},audio:false}, video, result => {
          if (!result || epoch !== scannerEpoch || !dialog.open) return;
          if (!cameraReady) {earlyCode = result.getText();return;}
          stopScanner();
          perform(() => inspectPass(result.getText()), 'Sedang menyemak QR…');
        }
      );
      if (epoch !== scannerEpoch || !dialog.open) {controls.stop();return;}
      cameraControls = controls;
      cameraReady = true;
    } catch (error) {
      if (epoch === scannerEpoch && dialog.open) throw error;
    }
    if (earlyCode && epoch === scannerEpoch && dialog.open) {stopScanner();await inspectPass(earlyCode);}
  }, 'Sedang membuka kamera…', {canClose:true});

}
let checkinQuery='';
function renderAttendanceDesk(target){
 target.innerHTML=`<section class="checkin-desk"><p class="eyebrow">KAUNTER PENDAFTARAN</p><h2>Carian graduan.</h2><div class="counter-metrics"><div><strong>${data.registrations.reduce((n,r)=>n+(r.attendance?.partySize||0),0)}</strong><span>ORANG SUDAH HADIR</span></div><div><strong>${data.registrations.reduce((n,r)=>n+1+r.guardians.length,0)-data.registrations.reduce((n,r)=>n+(r.attendance?.partySize||0),0)}</strong><span>BELUM DAFTAR MASUK</span></div><div><strong>${data.registeredStudents}</strong><span>GRADUAN BERDAFTAR</span></div></div><p>Cari nama anak. Tandakan graduan dan tetamu yang sudah tiba, kemudian sahkan kehadiran.</p><label class="field"><span>CARI NAMA GRADUAN</span><input id="checkin-search" type="search" autocomplete="off" placeholder="Sebut nama anak, cari di sini…" value="${E(checkinQuery)}"></label><p id="checkin-match-count" role="status"></p><div id="checkin-matches" class="checkin-matches"></div><details class="counter-alternative"><summary>Pilihan lain: imbas QR sedia ada</summary><button type="button" class="button button-plain" id="counter-qr">IMBAS QR</button></details></section>`;
 const input=$('#checkin-search'),results=$('#checkin-matches');
 const show=()=>{
  const terms=checkinQuery.trim().toLocaleUpperCase('ms').split(/\s+/).filter(Boolean);
  const rows=data.registrations.filter(r=>terms.every(term=>r.student.name.toLocaleUpperCase('ms').includes(term)));
  $('#checkin-match-count').textContent=rows.length+' graduan ditemui';
  results.innerHTML=rows.map(r=>{const n=r.attendance?.partySize||0,total=1+r.guardians.length;return `<button type="button" class="checkin-family" data-checkin-id="${E(r.id)}"><span><strong>${E(r.student.name)}</strong><small>${E(r.student.className)} · ${r.guardians.length} tetamu</small></span><span class="checkin-state">${n===total?'SEMUA SUDAH HADIR':n?n+'/'+total+' SUDAH HADIR':'BELUM HADIR'}${r.outstandingCents>0?'<small>PERLU SEMAKAN BAYARAN</small>':''}</span></button>`;}).join('')||'<p>Tiada padanan. Semak ejaan atau rujuk urus setia utama.</p>';
  results.querySelectorAll('[data-checkin-id]').forEach(b=>b.onclick=()=>perform(()=>inspectRegistration(b.dataset.checkinId),'Sedang membuka senarai keluarga…'));
 };
 input.oninput=()=>{checkinQuery=input.value;show();};$('#counter-qr').onclick=showScanner;show();
}
async function inspectRegistration(registrationId){
 const locator={registrationId};const {pass,canCheckIn}=await api('admin.inspectPass',locator,token);renderInspectedPass(locator,pass,canCheckIn);
}
async function inspectPass(code){
  if(!/^TWY26-[a-f0-9]{64}$/.test(code))throw new Error('QR tidak sah. Gunakan QR Kehadiran rasmi graduasi.');
  const {pass,canCheckIn}=await api('admin.inspectPass',{code},token);
  renderInspectedPass(code,pass,canCheckIn);
}
function renderInspectedPass(code,pass,canCheckIn){
  const locator=typeof code==='string'?{code}:code;
  const used=pass.remainingCount===0,allowed=pass.available&&!used&&canCheckIn;
  open(`<h2 id="admin-dialog-title">${used?'Semua sudah hadir':pass.available?'Pilih ahli yang hadir':'Bayaran belum lengkap'}</h2><section class="pass-card"><h3>${E(pass.student.name)}</h3><p>Kelas ${E(pass.student.className)} · 1 murid + ${pass.guardianCount} waris</p><p class="pass-status ${pass.checkedInCount?'used':''}">${pass.checkedInCount} DARIPADA ${pass.partySize} ORANG SUDAH HADIR</p>${!pass.available?'<p class="info-note">Bayaran penuh belum disahkan. Kehadiran tidak boleh direkodkan.</p>':''}</section>${seatingCard(pass.seating)}<div class="attendance-list">${pass.people.map(person=>`<label class="attendance-person"><input type="checkbox" data-person-id="${E(person.id)}" ${person.checkedInAt?'checked disabled':''}><span><strong>${E(person.name)}</strong><small>${person.role} · ${person.checkedInAt?'Sudah hadir · '+E(new Date(person.checkedInAt).toLocaleTimeString('ms-MY')):'Belum hadir'}</small></span></label>`).join('')}</div>${!canCheckIn&&!used?'<p class="info-note">Daftar masuk dibuka pada tarikh majlis, 2 Disember 2026.</p>':''}<div class="payment-options">${!used?'<button class="button button-plain" id="select-remaining">PILIH SEMUA YANG BELUM HADIR</button>':''}<button class="button button-navy" id="confirm-checkin" disabled>SAHKAN PILIHAN</button><button class="button button-plain" id="scan-next">CARI KELUARGA SETERUSNYA</button></div>`);
  const selected=()=>[...body.querySelectorAll('[data-person-id]:checked:not(:disabled)')].map(el=>el.dataset.personId);
  const refresh=()=>{const n=selected().length;$('#confirm-checkin').disabled=!allowed||!n;$('#confirm-checkin').textContent=n?'SAHKAN HADIR · '+n+' ORANG':'SAHKAN PILIHAN';};
  body.querySelectorAll('[data-person-id]').forEach(el=>el.onchange=refresh);
  $('#select-remaining')?.addEventListener('click',()=>{body.querySelectorAll('[data-person-id]:not(:disabled)').forEach(el=>el.checked=true);refresh();});
  $('#scan-next').onclick=()=>{dialog.close();currentTab='attendance';render();$('#checkin-search')?.focus();};
  $('#confirm-checkin').onclick=()=>{const personIds=selected();return perform(async()=>{const button=$('#confirm-checkin');button.disabled=true;try{const result=await api('admin.checkIn',{...locator,personIds},token);renderInspectedPass(code,result.pass,true);const confirmation=document.createElement('p');confirmation.className='checkin-confirmation';confirmation.setAttribute('role','status');confirmation.textContent=result.alreadyUsed?'KEHADIRAN TELAH DIREKODKAN':result.addedCount+' ORANG BERJAYA DIDAFTAR MASUK — SILA KE MEJA YANG DIPAPARKAN';body.querySelector('.seating-card').before(confirmation);load().catch(()=>notice('Kehadiran disimpan. Muat semula dashboard jika ringkasan belum berubah.'));notice(result.alreadyUsed?'Ahli yang dipilih sudah direkodkan. Tiada kiraan berganda.':result.addedCount+' orang berjaya direkodkan hadir.');}catch(e){refresh();throw e;}}, 'Sedang merekodkan kehadiran…');};
}
