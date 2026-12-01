const dayMs = 86400000;
const malaysiaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'
});

export function eventPresentation(settings, now = Date.now()) {
  const parts = Object.fromEntries(malaysiaDate.formatToParts(new Date(now)).map(p => [p.type,p.value]));
  const today = Date.parse(parts.year + '-' + parts.month + '-' + parts.day + 'T00:00:00+08:00');
  const eventStart = Date.parse(settings.eventDate + 'T00:00:00+08:00');
  const deadlineEnd = Date.parse(settings.paymentDeadline + 'T00:00:00+08:00') + dayMs;
  const days = Math.round((eventStart - today) / dayMs);
  const qrMode = now >= eventStart - dayMs;
  const closed = now >= deadlineEnd || settings.registrationOpen === false;
  let countdown = 'Jumpa di hari graduasi.';
  if (days > 1) countdown = days + ' hari lagi untuk kita raikan bersama.';
  if (days === 1) countdown = 'Esok hari graduasi kita!';
  if (days === 0) countdown = 'Hari ini hari graduasi kita!';
  return {
    closed, qrMode, countdown,
    label:'Semak / Kemaskini',
    description:'Semak nombor meja, senarai tetamu dan status bayaran. Kehadiran didaftarkan oleh urus setia di kaunter; QR tidak diperlukan.'
  };
}
