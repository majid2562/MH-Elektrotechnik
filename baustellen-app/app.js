/* Baustellen-Protokoll + Zeiterfassung + Mitarbeiter & Notiz (client-only) */
const $ = (sel)=>document.querySelector(sel);
const state = {
  fotos: [],
  time: { running:false, paused:false, startTs:null, entries:[] } // {start,end,durationMs,staff,note}
};
const storageKey = 'baustellen-protokoll-v1';

const feld = {
  projekt: $('#projekt'),
  adresse: $('#adresse'),
  datum: $('#datum'),
  kunde: $('#kunde'),
  kontakt: $('#kontakt'),
  beschreibung: $('#beschreibung'),
  material: $('#material'),
  arbeitszeit: $('#arbeitszeit'),
  fotos: $('#fotos'),
  fotoInput: $('#fotoInput'),
  sigCanvas: $('#sig'),
  sigName: $('#sigName'),
  // timer & staff
  staffList: $('#staffList'),
  staffSelect: $('#staffSelect'),
  segmentNote: $('#segmentNote'),
  startBtn: $('#startBtn'),
  pauseBtn: $('#pauseBtn'),
  resumeBtn: $('#resumeBtn'),
  stopBtn: $('#stopBtn'),
  resetTimerBtn: $('#resetTimerBtn'),
  timerDisplay: $('#timerDisplay'),
  sessionsTableBody: document.querySelector('#sessionsTable tbody'),
  totalDuration: $('#totalDuration'),
};

(function init(){
  const today = new Date().toISOString().slice(0,10);
  if(!feld.datum.value) feld.datum.value = today;
  restoreDraft();
  setupSignaturePad();
  setupInstallPrompt();
  setupPhotos();
  setupTimeTracking();
  setupStaff();
})();

/* Staff */
function setupStaff(){
  // Parse comma separated list into select options
  function rebuildSelect(){
    const list = (feld.staffList.value||'').split(',').map(s=>s.trim()).filter(Boolean);
    const current = feld.staffSelect.value;
    feld.staffSelect.innerHTML = '<option value="">(ohne Auswahl)</option>' + list.map(n=>`<option>${escapeHtml(n)}</option>`).join('');
    if (list.includes(current)) feld.staffSelect.value = current;
  }
  feld.staffList.addEventListener('input', ()=>{ rebuildSelect(); saveDraft(); });
  rebuildSelect();
}
function escapeHtml(s){ return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* Photos */
function setupPhotos(){
  feld.fotoInput.addEventListener('change', async (e)=>{
    const files = Array.from(e.target.files || []);
    for (const f of files){
      if (!f.type.startsWith('image/')) continue;
      const dataUrl = await fileToDataURL(f);
      state.fotos.push({id: crypto.randomUUID(), dataUrl});
    }
    renderFotos(); saveDraft();
    feld.fotoInput.value = '';
  });
}
function renderFotos(){
  feld.fotos.innerHTML = '';
  state.fotos.forEach((ph)=>{
    const wrap = document.createElement('div'); wrap.className='thumb';
    const img = document.createElement('img'); img.src = ph.dataUrl;
    const btn = document.createElement('button'); btn.className='remove-btn'; btn.textContent='×';
    btn.onclick = ()=>{ state.fotos = state.fotos.filter(p=>p.id!==ph.id); renderFotos(); saveDraft(); };
    wrap.appendChild(img); wrap.appendChild(btn); feld.fotos.appendChild(wrap);
  });
}
function fileToDataURL(file){
  return new Promise((res, rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(file); });
}

/* Signature */
let drawing=false,last=null;
function setupSignaturePad(){
  const c = feld.sigCanvas, ctx=c.getContext('2d');
  ctx.lineWidth=2; ctx.lineCap='round'; ctx.strokeStyle='#e6e6e6';
  function pos(evt){
    const rect=c.getBoundingClientRect();
    const x=(evt.touches?evt.touches[0].clientX:evt.clientX)-rect.left;
    const y=(evt.touches?evt.touches[0].clientY:evt.clientY)-rect.top;
    const sx=c.width/rect.width, sy=c.height/rect.height;
    return {x:x*sx, y:y*sy};
  }
  function start(e){ drawing=true; last=pos(e); e.preventDefault(); }
  function move(e){ if(!drawing) return; const p=pos(e); ctx.beginPath(); ctx.moveTo(last.x,last.y); ctx.lineTo(p.x,p.y); ctx.stroke(); last=p; e.preventDefault(); }
  function end(){ drawing=false; saveDraft(); }
  c.addEventListener('mousedown',start); c.addEventListener('mousemove',move); window.addEventListener('mouseup',end);
  c.addEventListener('touchstart',start,{passive:false}); c.addEventListener('touchmove',move,{passive:false}); c.addEventListener('touchend',end);
  $('#clearSig').addEventListener('click', ()=>{ ctx.clearRect(0,0,c.width,c.height); saveDraft(); });
}

/* Time tracking */
let ticker=null;
function setupTimeTracking(){
  feld.startBtn.addEventListener('click', onStart);
  feld.pauseBtn.addEventListener('click', onPause);
  feld.resumeBtn.addEventListener('click', onResume);
  feld.stopBtn.addEventListener('click', onStop);
  feld.resetTimerBtn.addEventListener('click', onResetTimer);
  renderSessions(); updateTimerUI();
}
function onStart(){
  if (state.time.running) return;
  state.time.running = true; state.time.paused=false; state.time.startTs=Date.now();
  startTicker(); updateTimerUI(); saveDraft();
}
function currentStaff(){ return feld.staffSelect.value || ''; }
function currentNote(){ return feld.segmentNote.value || ''; }
function onPause(){
  if (!state.time.running || state.time.paused) return;
  const now=Date.now(); addEntry(state.time.startTs, now, currentStaff(), currentNote());
  state.time.paused=true; stopTicker(); updateTimerUI(); saveDraft();
}
function onResume(){
  if (!state.time.running || !state.time.paused) return;
  state.time.paused=false; state.time.startTs=Date.now();
  startTicker(); updateTimerUI(); saveDraft();
}
function onStop(){
  if (!state.time.running) return;
  const now=Date.now();
  if (!state.time.paused && state.time.startTs){
    addEntry(state.time.startTs, now, currentStaff(), currentNote());
  }
  state.time.running=false; state.time.paused=false; state.time.startTs=null;
  stopTicker(); updateTimerUI(); saveDraft();
}
function onResetTimer(){
  if (!confirm('Zeiterfassung wirklich zurücksetzen?')) return;
  state.time.running=false; state.time.paused=false; state.time.startTs=null; state.time.entries=[];
  stopTicker(); renderSessions(); updateTimerUI(); saveDraft();
}
function addEntry(start,end,staff,note){
  if (!start || !end || end<=start) return;
  state.time.entries.push({start, end, durationMs:end-start, staff: staff||'', note: note||''});
  renderSessions();
}
function renderSessions(){
  const tbody=feld.sessionsTableBody; tbody.innerHTML='';
  const entries = state.time.entries || [];
  entries.forEach((e,i)=>{
    const tr=document.createElement('tr');
    tr.innerHTML = `<td>${i+1}</td>
      <td>${escapeHtml(e.staff||'')}</td>
      <td>${new Date(e.start).toLocaleString()}</td>
      <td>${new Date(e.end).toLocaleString()}</td>
      <td>${formatHM(e.durationMs)}</td>
      <td class="note-cell">${escapeHtml(e.note||'')}</td>
      <td></td>`;
    const tdActions = tr.lastChild;
    const edit=document.createElement('button'); edit.textContent='Bearbeiten'; edit.className='row-edit';
    edit.onclick=()=>{
      const newStaff = prompt('Mitarbeiter:', e.staff||'');
      if (newStaff===null) return;
      const newNote = prompt('Notiz:', e.note||'');
      if (newNote===null) return;
      e.staff = newStaff.trim(); e.note = newNote;
      renderSessions(); updateTimerUI(); saveDraft();
    };
    const del=document.createElement('button'); del.textContent='Löschen'; del.className='row-del';
    del.onclick=()=>{ state.time.entries.splice(i,1); renderSessions(); updateTimerUI(); saveDraft(); };
    tdActions.appendChild(edit); tdActions.appendChild(del);
    tbody.appendChild(tr);
  });
  feld.totalDuration.textContent = formatHM(totalDurationMs());
}
function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function startTicker(){
  if (ticker) return;
  ticker=setInterval(()=>{ feld.timerDisplay.textContent=formatHMS(getElapsedMsHuman()); }, 1000);
  feld.timerDisplay.textContent=formatHMS(getElapsedMsHuman());
}
function stopTicker(){ if (ticker){ clearInterval(ticker); ticker=null; } }
function getElapsedMsHuman(){
  let base=totalDurationMs();
  if (state.time.running && !state.time.paused && state.time.startTs){ base += (Date.now()-state.time.startTs); }
  return base;
}
function totalDurationMs(){ return (state.time.entries||[]).reduce((s,e)=>s+(e.durationMs||0),0); }
function formatHMS(ms){ const s=Math.floor(ms/1000); const h=Math.floor(s/3600); const m=Math.floor((s%3600)/60); const sec=s%60; return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`; }
function formatHM(ms){ const s=Math.floor(ms/1000); const h=Math.floor(s/3600); const m=Math.floor((s%3600)/60); return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`; }
function updateTimerUI(){
  const r=state.time.running, p=state.time.paused;
  feld.startBtn.disabled = r; feld.pauseBtn.disabled = !r || p; feld.resumeBtn.disabled = !r || !p; feld.stopBtn.disabled = !r;
  feld.timerDisplay.textContent = formatHMS(getElapsedMsHuman());
}

/* Save/Restore */
$('#saveBtn').addEventListener('click', ()=>{ saveDraft(); alert('Entwurf lokal gespeichert 👍'); });
$('#resetBtn').addEventListener('click', ()=>{
  if(confirm('Formular wirklich leeren?')){
    localStorage.removeItem(storageKey);
    Object.values(feld).forEach(el=>{ if(el && 'value' in el) el.value=''; });
    state.fotos=[]; renderFotos();
    onResetTimer();
  }
});
function saveDraft(){
  try{
    const c = feld.sigCanvas.toDataURL('image/png');
    const data = {
      projekt: feld.projekt.value, adresse: feld.adresse.value, datum: feld.datum.value,
      kunde: feld.kunde.value, kontakt: feld.kontakt.value, beschreibung: feld.beschreibung.value,
      material: feld.material.value, arbeitszeit: feld.arbeitszeit.value,
      sigName: feld.sigName.value, sigDataUrl: c, fotos: state.fotos, time: state.time,
      staffList: feld.staffList.value, staffSelect: feld.staffSelect.value, segmentNote: feld.segmentNote.value
    };
    localStorage.setItem(storageKey, JSON.stringify(data));
  }catch(e){ console.error('saveDraft failed', e); }
}
function restoreDraft(){
  const raw=localStorage.getItem(storageKey); if(!raw) return;
  try{
    const d=JSON.parse(raw);
    feld.projekt.value=d.projekt||''; feld.adresse.value=d.adresse||'';
    feld.datum.value=d.datum||new Date().toISOString().slice(0,10);
    feld.kunde.value=d.kunde||''; feld.kontakt.value=d.kontakt||'';
    feld.beschreibung.value=d.beschreibung||''; feld.material.value=d.material||'';
    feld.arbeitszeit.value=d.arbeitszeit||''; feld.sigName.value=d.sigName||'';
    state.fotos=Array.isArray(d.fotos)?d.fotos:[]; renderFotos();
    if(d.sigDataUrl){ const img=new Image(); img.onload=()=>{ feld.sigCanvas.getContext('2d').drawImage(img,0,0, feld.sigCanvas.width, feld.sigCanvas.height); }; img.src=d.sigDataUrl; }
    if(d.time){ state.time.entries=Array.isArray(d.time.entries)?d.time.entries:[]; state.time.running=false; state.time.paused=false; state.time.startTs=null; }
    if(typeof d.staffList==='string'){ feld.staffList.value=d.staffList; }
    // rebuild select after setting list
    const list = (feld.staffList.value||'').split(',').map(s=>s.trim()).filter(Boolean);
    feld.staffSelect.innerHTML = '<option value="">(ohne Auswahl)</option>' + list.map(n=>`<option>${escapeHtml(n)}</option>`).join('');
    if(typeof d.staffSelect==='string'){ feld.staffSelect.value=d.staffSelect; }
    if(typeof d.segmentNote==='string'){ feld.segmentNote.value=d.segmentNote; }
  }catch(e){ console.error(e); }
}

/* PDF */
$('#pdfBtn').addEventListener('click', async ()=>{
  try{
    saveDraft();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({unit:'mm', format:'a4'});
    const pageW=210, pageH=297, margin=12; let y=margin;
    const addLine=(label,value)=>{ const line=label+': '+(value||'-'); doc.setFontSize(11); const lines=doc.splitTextToSize(line, pageW-2*margin); doc.text(lines, margin, y); y+=lines.length*6; };

    doc.setFontSize(16); doc.text('Baustellen-Protokoll', margin, y); y+=8;
    addLine('Projekt', feld.projekt.value); addLine('Adresse', feld.adresse.value); addLine('Datum', feld.datum.value);
    addLine('Kund:in', feld.kunde.value); addLine('Kontakt', feld.kontakt.value);

    doc.setFontSize(13); doc.text('Arbeiten / Notizen', margin, y); y+=6;
    doc.setFontSize(11); const desc=doc.splitTextToSize(feld.beschreibung.value||'-', pageW-2*margin); doc.text(desc, margin, y); y+=desc.length*6+4;

    if(feld.material.value){ doc.setFontSize(13); doc.text('Materialien', margin, y); y+=6; doc.setFontSize(11); const mat=doc.splitTextToSize(feld.material.value, pageW-2*margin); doc.text(mat, margin, y); y+=mat.length*6+4; }
    if(feld.arbeitszeit.value){ addLine('Arbeitszeit (manuell)', feld.arbeitszeit.value); }

    // Time tracking
    const entries=state.time.entries||[];
    doc.setFontSize(13); doc.text('Zeiterfassung', margin, y); y+=6;
    doc.setFontSize(11);
    if(!entries.length){ doc.text('- Keine Einträge -', margin, y); y+=6; }
    else{
      const colX=[margin, margin+12, margin+62, margin+120, margin+160, margin+180];
      // headers: #, Mitarbeiter, Start, Ende, Dauer, Notiz (Notiz wird in eigenes Absatz unter Zeile gepackt, um Platz zu sparen)
      doc.text('#', colX[0], y);
      doc.text('Mitarb.', colX[1], y);
      doc.text('Start', colX[2], y);
      doc.text('Ende', colX[3], y);
      doc.text('Dauer', colX[4], y);
      y+=6;
      let totalMs=0;
      entries.forEach((e,i)=>{
        if (y>pageH-30){ doc.addPage(); y=margin; }
        doc.text(String(i+1), colX[0], y);
        doc.text((e.staff||'-'), colX[1], y);
        doc.text(new Date(e.start).toLocaleString(), colX[2], y);
        doc.text(new Date(e.end).toLocaleString(), colX[3], y);
        doc.text(formatHM(e.durationMs), colX[4], y);
        totalMs += (e.durationMs||0);
        y+=5;
        if (e.note){
          const noteLines = doc.splitTextToSize('Notiz: '+e.note, pageW - margin - colX[1]);
          doc.setFontSize(10);
          doc.text(noteLines, colX[1], y);
          doc.setFontSize(11);
          y += noteLines.length*4.2 + 1;
        }
      });
      if (y>pageH-20){ doc.addPage(); y=margin; }
      doc.text('Gesamt: '+formatHM(totalMs)+' (hh:mm)', margin, y); y+=8;
    }

    // Fotos
    if(state.fotos.length){
      doc.setFontSize(13); if (y>pageH-80){ doc.addPage(); y=margin; }
      doc.text('Fotos', margin, y); y+=6;
      for (const [idx, ph] of state.fotos.entries()){
        const {w,h} = await imgDims(ph.dataUrl, pageW-2*margin, 80);
        if (y+h > pageH-40){ doc.addPage(); y=margin; }
        doc.addImage(ph.dataUrl, 'JPEG', margin, y, w, h, undefined, 'FAST');
        doc.setFontSize(9); doc.text(`Foto ${idx+1}`, margin, y+h+4);
        y+=h+10;
      }
    }

    // Signature
    const sigDataUrl = feld.sigCanvas.toDataURL('image/png');
    if (y>pageH-60){ doc.addPage(); y=margin; }
    doc.setFontSize(13); doc.text('Unterschrift Kund:in', margin, y); y+=6;
    doc.addImage(sigDataUrl, 'PNG', margin, y, 80, 25); y+=30;
    doc.setFontSize(11); doc.text('Name (Druckschrift): '+(feld.sigName.value||'-'), margin, y); y+=8;

    doc.save((feld.projekt.value || 'Baustellen-Protokoll') + '.pdf');
  }catch(err){ console.error(err); alert('Fehler beim Erzeugen des PDFs: '+err.message); }
});

async function imgDims(dataUrl, maxW, maxH){
  const img = await loadImage(dataUrl);
  const r = Math.min(maxW/img.width, maxH/img.height);
  return { w: Math.round(img.width*r), h: Math.round(img.height*r) };
}
function loadImage(src){ return new Promise((res, rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=src; }); }

/* PWA */
let deferredPrompt;
function setupInstallPrompt(){
  const installBtn = document.getElementById('installBtn');
  window.addEventListener('beforeinstallprompt', (e)=>{ e.preventDefault(); deferredPrompt=e; installBtn.hidden=false; });
  installBtn.addEventListener('click', async ()=>{ installBtn.hidden=true; if(!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt=null; });
}
