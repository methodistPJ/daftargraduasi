import {escapeHTML as E} from './api.js';
export function seatingCard(seating) {
  if(!seating?.assigned)return '<section class="seating-card"><h3>MEJA ANDA</h3><p>Penempatan meja sedang disediakan oleh urus setia.</p></section>';
  const parent=seating.needsReview?'SILA RUJUK URUS SETIA':seating.parentTable||'TIADA TETAMU BERDAFTAR';
  return `<section class="seating-card" aria-label="Penempatan meja keluarga"><p class="eyebrow">PENEMPATAN MEJA ANDA</p><div class="seating-grid"><div><span>IBU BAPA / TETAMU</span><strong class="${seating.parentTable?'':'seating-note'}">${E(parent)}</strong></div><div><span>GRADUAN</span><strong>${E(seating.studentTable)}</strong></div></div>${seating.needsReview?'<p>Senarai tetamu telah berubah. Sila rujuk urus setia untuk pengesahan meja tetamu.</p>':'<p>Ibu bapa dan tetamu dalam pendaftaran ini ditempatkan semeja. Graduan duduk di kawasan graduan.</p>'}</section>`;
}
