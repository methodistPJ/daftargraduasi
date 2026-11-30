/* Private seating assignments are stored separately from registrations and payments. */
var TWYSeating = (function () {
  const capacities = {P1:8,P2:8,P3:8,P4:8,P5:8,P6:10,P7:8,P8:8,P9:8,P10:8,P11:8};
  function fail(message) {const e=new Error(message);e.code='INVALID_SEATING';e.status=400;throw e;}
  function sameIds(a,b) {return a.length===b.length && [...a].sort().join('|')===[...b].sort().join('|');}
  function validate(state,input) {
    const active=state.registrations.filter(r=>r.status==='ACTIVE'), rows=input.assignments;
    if(!Array.isArray(rows)||rows.length!==active.length)fail('Pelan mesti meliputi semua pendaftaran aktif.');
    if(new Set(rows.map(r=>r.registrationId)).size!==rows.length)fail('Pendaftaran berulang dalam pelan.');
    const parents={},students={};
    const assignments=rows.map(row=>{
      const r=active.find(r=>r.id===row.registrationId);
      if(!r||r.studentId!==row.studentId)fail('Padanan graduan tidak sah.');
      const guardians=state.guardians.filter(g=>g.registrationId===r.id&&g.active).map(g=>g.id);
      if(!Array.isArray(row.guardianIds)||!sameIds(guardians,row.guardianIds))fail('Senarai tetamu telah berubah. Semak pelan semula.');
      if(!/^M[1-7]$/.test(row.studentTable))fail('Meja graduan tidak sah.');
      if(guardians.length ? !capacities[row.parentTable] : row.parentTable!==null)fail('Meja tetamu tidak sah.');
      students[row.studentTable]=(students[row.studentTable]||0)+1;
      if(guardians.length)parents[row.parentTable]=(parents[row.parentTable]||0)+guardians.length;
      return {registrationId:r.id,studentId:r.studentId,studentTable:row.studentTable,parentTable:row.parentTable,guardianIds:guardians,version:'2026-11-30-v1'};
    });
    if(Object.keys(parents).some(k=>parents[k]>capacities[k])||Object.keys(students).some(k=>students[k]>8))fail('Bilangan tetamu melebihi kapasiti meja tetap.');
    return assignments;
  }
  function view(state,id,saved) {
    const r=state.registrations.find(r=>r.id===id);
    if(!r||!saved||saved.registrationId!==id||saved.studentId!==r.studentId)return {assigned:false,studentTable:null,parentTable:null,needsReview:false};
    const ids=state.guardians.filter(g=>g.registrationId===id&&g.active).map(g=>g.id);
    const changed=!Array.isArray(saved.guardianIds)||!sameIds(ids,saved.guardianIds);
    return {assigned:true,studentTable:saved.studentTable,parentTable:changed?null:saved.parentTable,needsReview:changed,version:saved.version};
  }
  return {validate,view};
})();
if(typeof globalThis!=='undefined')globalThis.TWYSeating=TWYSeating;
if(typeof module!=='undefined'&&module.exports)module.exports=TWYSeating;
