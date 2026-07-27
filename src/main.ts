import { defaultLookParams, zeroGeometry, type LookParams, type Adjust, type PhotoNudge, type Geometry } from './retouch/types';
import { decodeImage } from './retouch/decode';
import { extractLook } from './retouch/reference';
import { processFile, processPixels } from './retouch/pipeline';
import { warpGeometry } from './retouch/geometry';
import { sharpen } from './retouch/sharpen';
import { analyzeImage, analyzeBatch, type ImageStats, type AutoParams } from './retouch/autocorrect';
import JSZip from 'jszip';

type Preview = { pixels: Uint8ClampedArray; w: number; h: number };
type Row = { id: string; file: File; beforeUrl: string; afterUrl: string; blob: Blob; nudge: PhotoNudge; geometry: Geometry; preview: Preview; stats: ImageStats };

const GEO: { key: keyof Geometry; label: string }[] = [
  { key: 'vKeystone', label: '세로 원근' },
  { key: 'hKeystone', label: '가로 원근' },
  { key: 'rotation', label: '수평(회전)' },
];

const ADJ: { key: keyof Adjust; label: string }[] = [
  { key: 'exposure', label: '노출' },
  { key: 'temp', label: '따뜻함' },
  { key: 'tint', label: '틴트' },
  { key: 'contrast', label: '대비' },
  { key: 'highlights', label: '하이라이트' },
  { key: 'shadows', label: '섀도우' },
  { key: 'saturation', label: '채도' },
];
const NUDGE_KEYS: (keyof Adjust)[] = ['exposure', 'temp', 'contrast', 'highlights', 'shadows', 'saturation'];

let look: LookParams = defaultLookParams();
let rows: Row[] = [];
let selectedId: string | null = null;
let gen = 0;
let reprocessTimer: number | undefined;
let auto: AutoParams | null = null;   // 배치 전체에서 도출한 통일 자동보정값
let smartAuto = true;                 // 스마트 자동보정 on/off
let refUrl: string | null = null;     // 기준 이미지 미리보기 URL

// 로드된 모든 사진을 함께 분석해 하나의 통일 자동값을 도출 (off면 null → 기본 보정)
function recomputeAuto() {
  auto = smartAuto && rows.length ? analyzeBatch(rows.map((r) => r.stats)) : null;
}

const $ = (id: string) => document.getElementById(id)!;
const statusEl = $('status');
const gridEl = $('grid');

const uid = () => {
  try { return crypto.randomUUID(); } catch { return 'id-' + Date.now() + '-' + Math.floor(Math.random() * 1e6); }
};
const fileStem = (name: string) => name.replace(/\.[^.]+$/, '') || 'photo';
function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
let statusMsg = '';
let busyState = false;
function paintStatus() {
  statusEl.textContent = '';
  if (busyState && statusMsg) { const s = document.createElement('span'); s.className = 'spinner'; statusEl.appendChild(s); }
  if (statusMsg) statusEl.appendChild(document.createTextNode(statusMsg));
}
const setStatus = (t: string) => { statusMsg = t; paintStatus(); };
const setBusy = (b: boolean) => {
  busyState = b;
  document.body.classList.toggle('busy', b);
  const dl = document.getElementById('downloadBtn') as HTMLButtonElement | null;
  if (dl) dl.disabled = b; // 처리 중 다운로드 금지(빈 blob 방지)
  paintStatus();
};
let toastTimer: number | undefined;
function showToast(msg: string, type: '' | 'success' | 'error' = '') {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.className = 'toast' + (type ? ' ' + type : ''); }, 2600);
}

// 실시간 미리보기용 축소본(긴 변 ~760px) 생성 — 슬라이더 드래그 시 즉시 렌더
function makePreview(pixels: Uint8ClampedArray, w: number, h: number, maxEdge = 1100): Preview {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
  const src = new OffscreenCanvas(w, h);
  src.getContext('2d')!.putImageData(new ImageData(pixels, w, h), 0, 0);
  const dst = new OffscreenCanvas(tw, th);
  const dctx = dst.getContext('2d')!;
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(src, 0, 0, tw, th);
  return { pixels: dctx.getImageData(0, 0, tw, th).data, w: tw, h: th };
}

function slider(
  label: string, value: number, min: number, max: number,
  onInput: (v: number) => void, fmt?: (v: number) => string,
): HTMLElement {
  const row = document.createElement('div'); row.className = 'ctl';
  const lab = document.createElement('label');
  const name = document.createElement('span'); name.textContent = label;
  const val = document.createElement('span'); val.className = 'val'; val.textContent = fmt ? fmt(value) : String(value);
  lab.appendChild(name); lab.appendChild(val);

  const box = document.createElement('div'); box.className = 'ctl-input';
  const inp = document.createElement('input');
  inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = '1'; inp.value = String(value);
  const apply = (v: number) => {
    v = Math.max(min, Math.min(max, Math.round(v)));
    inp.value = String(v);
    onInput(v);
    val.textContent = fmt ? fmt(v) : String(v);
  };
  inp.addEventListener('input', () => apply(Number(inp.value)));
  const step = (txt: string, d: number) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'step'; b.textContent = txt; b.tabIndex = -1;
    b.addEventListener('click', () => apply(Number(inp.value) + d)); // ±1 미세조정
    return b;
  };
  box.appendChild(inp);
  box.appendChild(step('▼', -1));
  box.appendChild(step('▲', 1));
  row.appendChild(lab); row.appendChild(box);
  return row;
}

function renderControls() {
  const wrap = $('controls'); wrap.innerHTML = '';
  wrap.appendChild(slider(
    '매칭 강도', Math.round(look.matchStrength * 100), 0, 100,
    (v) => { look = { ...look, matchStrength: v / 100 }; reprocessAll(); },
    (v) => `${v}%`,
  ));
  for (const { key, label } of ADJ) {
    wrap.appendChild(slider(
      label, look.adjust[key], -100, 100,
      (v) => { look = { ...look, adjust: { ...look.adjust, [key]: v } }; reprocessAll(); },
    ));
  }
}

function renderGrid() {
  ($('empty') as HTMLElement).hidden = rows.length > 0;
  ($('clearAllBtn') as HTMLElement).hidden = rows.length === 0;
  gridEl.innerHTML = '';
  for (const r of rows) {
    const cell = document.createElement('button');
    cell.className = 'cell' + (r.id === selectedId ? ' sel' : '');
    const img = document.createElement('img'); img.src = r.afterUrl; img.alt = '보정본';
    cell.appendChild(img);
    const del = document.createElement('span');
    del.className = 'cell-del'; del.textContent = '×'; del.title = '이 사진 삭제';
    del.addEventListener('click', (e) => { e.stopPropagation(); removePhoto(r.id); }); // 선택되지 않고 삭제만
    cell.appendChild(del);
    cell.addEventListener('click', () => {
      selectedId = r.id; renderNudge(); renderGrid(); // 사진 클릭 → 우측 보정 패널 갱신
    });
    gridEl.appendChild(cell);
  }
}

// 개별 사진 삭제
function removePhoto(id: string) {
  const idx = rows.findIndex((r) => r.id === id);
  if (idx < 0) return;
  const [r] = rows.splice(idx, 1);
  URL.revokeObjectURL(r.beforeUrl);
  URL.revokeObjectURL(r.afterUrl);
  if (selectedId === id) selectedId = rows.length ? rows[Math.min(idx, rows.length - 1)].id : null;
  recomputeAuto();
  renderGrid();
  updateSections();
  renderNudge();
  if (auto) void runReprocessAll(); // 스마트 자동보정 시 남은 사진 배치 통일값 재적용
}

function updateSections() {
  ($('downloadSection') as HTMLElement).hidden = rows.length === 0;
  if (!rows.find((r) => r.id === selectedId)) {
    selectedId = null;
    ($('nudgeSection') as HTMLElement).hidden = true;
    ($('editorPlaceholder') as HTMLElement).hidden = false;
    ($('editBody') as HTMLElement).hidden = true;
    ($('editHint') as HTMLElement).hidden = false;
  }
}

function renderNudge() {
  const sec = $('nudgeSection') as HTMLElement;
  const ph = $('editorPlaceholder') as HTMLElement;
  const body = $('editBody') as HTMLElement;
  const hint = $('editHint') as HTMLElement;
  const r = rows.find((x) => x.id === selectedId);
  if (!r) { sec.hidden = true; ph.hidden = false; body.hidden = true; hint.hidden = false; return; }
  sec.hidden = false; ph.hidden = true; body.hidden = false; hint.hidden = true;
  $('nudgeName').textContent = r.file.name;
  $('stageCap').textContent = r.file.name;
  const wrap = $('nudgeControls'); wrap.innerHTML = '';
  for (const key of NUDGE_KEYS) {
    const label = ADJ.find((a) => a.key === key)!.label;
    wrap.appendChild(slider(
      label, r.nudge[key] ?? 0, -100, 100,
      (v) => { r.nudge = { ...r.nudge, [key]: v }; livePreview(r); scheduleFull(r); },
    ));
  }
  const geoTitle = document.createElement('div');
  geoTitle.className = 'group-title';
  geoTitle.textContent = '수직수평 보정 (벽이 곧아질 때까지)';
  wrap.appendChild(geoTitle);
  for (const { key, label } of GEO) {
    wrap.appendChild(slider(
      label, r.geometry[key], -100, 100,
      (v) => { r.geometry = { ...r.geometry, [key]: v }; livePreview(r); scheduleFull(r); },
    ));
  }
  livePreview(r);
  drawFullToCanvas(r);
}

let fullTimer: number | undefined;

// 슬라이더 드래그 중: 축소본으로 즉시 캔버스 렌더 (실시간)
function livePreview(r: Row) {
  const p = r.preview;
  const colored = processPixels(p.pixels, look, r.nudge, auto);
  const warped = warpGeometry(colored, p.w, p.h, r.geometry);
  const out = sharpen(warped, p.w, p.h, 0.3);
  const cv = $('nudgePreview') as HTMLCanvasElement;
  cv.width = p.w; cv.height = p.h;
  cv.getContext('2d')!.putImageData(new ImageData(out, p.w, p.h), 0, 0);
  if (gridOn) drawGrid(cv);
}

// 드래그가 멈추면: 풀해상도 결과를 미리보기 캔버스에 그려 선명하게 표시
function drawFullToCanvas(r: Row) {
  const img = new Image();
  img.onload = () => {
    if (selectedId !== r.id) return;
    const cv = $('nudgePreview') as HTMLCanvasElement;
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    cv.getContext('2d')!.drawImage(img, 0, 0);
    if (gridOn) drawGrid(cv);
  };
  img.src = r.afterUrl;
}

let comparing = false;
// 원본 비교: 누르고 있는 동안 보정 전(원본 풀해상도)을 캔버스에 표시 — 보정본과 같은 해상도로 공정 비교
function showOriginal(r: Row) {
  const img = new Image();
  img.onload = () => {
    if (!comparing || selectedId !== r.id) return;
    const cv = $('nudgePreview') as HTMLCanvasElement;
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    cv.getContext('2d')!.drawImage(img, 0, 0);
    if (gridOn) drawGrid(cv);
  };
  img.src = r.beforeUrl;
}

let gridOn = false;
// 수직/수평 기준 격자 (화면 표시용 — 출력 파일에는 안 들어감)
function drawGrid(cv: HTMLCanvasElement) {
  const ctx = cv.getContext('2d')!;
  const w = cv.width, h = cv.height;
  const fr = [0.2, 0.4, 0.6, 0.8];
  ctx.save();
  ctx.lineWidth = Math.max(1, Math.round(w / 1000));
  const lines = (color: string, off: number) => {
    ctx.strokeStyle = color; ctx.beginPath();
    for (const f of fr) { const x = Math.round(w * f) + off; ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (const f of fr) { const y = Math.round(h * f) + off; ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  };
  lines('rgba(0,0,0,0.35)', 0);       // 어두운 선 + 흰 선 1px 오프셋 → 어느 배경에서도 보임
  lines('rgba(255,255,255,0.65)', 1);
  ctx.restore();
}

// 드래그가 잠깐 멈추면: 풀해상도로 최종 처리 → 그리드 썸네일·다운로드 blob 갱신
function scheduleFull(r: Row) {
  clearTimeout(fullTimer);
  fullTimer = window.setTimeout(() => { void reprocessRow(r); }, 220);
}

async function reprocessRow(r: Row) {
  const blob = await processFile(r.file, look, r.nudge, r.geometry, undefined, auto);
  URL.revokeObjectURL(r.afterUrl);
  r.blob = blob; r.afterUrl = URL.createObjectURL(blob);
  renderGrid();
  if (selectedId === r.id) drawFullToCanvas(r);
}

function reprocessAll() {
  if (rows.length === 0) return;
  clearTimeout(reprocessTimer);
  reprocessTimer = window.setTimeout(runReprocessAll, 140);
}

async function runReprocessAll() {
  if (rows.length === 0) return;
  const my = ++gen;
  setBusy(true); setStatus('처리 중…');
  for (const r of rows) {
    try {
      const blob = await processFile(r.file, look, r.nudge, r.geometry, undefined, auto);
      if (my !== gen) { setBusy(false); return; } // 더 새로운 조정이 시작됨 → 폐기
      if (r.afterUrl) URL.revokeObjectURL(r.afterUrl);
      r.blob = blob; r.afterUrl = URL.createObjectURL(blob);
    } catch { /* 이 사진만 건너뜀 — 나머지 배치는 계속 */ }
  }
  if (my !== gen) { setBusy(false); return; }
  renderGrid(); if (selectedId) renderNudge();
  setBusy(false); setStatus('');
}

async function useReference(f: File) {
  try {
    setStatus('기준 이미지 분석 중…');
    const { pixels } = await decodeImage(f);
    look = extractLook(pixels);
    renderControls();
    if (refUrl) URL.revokeObjectURL(refUrl);
    refUrl = URL.createObjectURL(f);
    ($('refPreview') as HTMLImageElement).src = refUrl;   // 기준 이미지 바로 보이기
    ($('refDrop') as HTMLElement).hidden = true;          // 업로드 박스 숨기고 미리보기+수정 버튼으로 교체
    ($('refPreviewWrap') as HTMLElement).hidden = false;
    setStatus('');
    showToast('기준 이미지 적용됨', 'success');
    reprocessAll();
  } catch (e) {
    setStatus('');
    showToast((e as Error)?.message || '기준 이미지를 읽지 못했습니다.', 'error');
  }
}

async function addPhotos(files: File[]) {
  setBusy(true); setStatus('불러오는 중…');
  let failed = false;
  try {
    for (const f of files) {
      try {
        const { pixels, width, height } = await decodeImage(f);
        const preview = makePreview(pixels, width, height);
        const stats = analyzeImage(preview.pixels);
        rows.push({
          id: uid(), file: f, nudge: {}, geometry: { ...zeroGeometry }, preview, stats,
          beforeUrl: URL.createObjectURL(f), afterUrl: URL.createObjectURL(f), blob: new Blob(),
        });
        renderGrid(); // 원본 썸네일 즉시 표시(처리되면 보정본으로 교체)
      } catch (e) {
        failed = true;
        setStatus((e as Error)?.message || '일부 파일을 처리하지 못했습니다.');
      }
    }
    recomputeAuto();          // 배치 전체 재분석 → 통일 자동값
    await runReprocessAll();  // 모든 사진을 통일 자동값으로 처리 + 그리드 갱신
  } finally {
    setBusy(false);           // 전부 실패해도 busy 해제
  }
  updateSections();
  if (!selectedId && rows.length) { selectedId = rows[0].id; renderGrid(); renderNudge(); } // 업로드 직후 첫 장을 편집기에 바로 표시
  if (failed) showToast('일부 파일을 처리하지 못했습니다 (JPEG/PNG만 가능).', 'error');
}

function wire() {
  ($('refInput') as HTMLInputElement).addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) useReference(f);
    (e.target as HTMLInputElement).value = '';
  });
  ($('photoInput') as HTMLInputElement).addEventListener('change', (e) => {
    const fs = Array.from((e.target as HTMLInputElement).files || []);
    if (fs.length) addPhotos(fs);
    (e.target as HTMLInputElement).value = '';
  });
  // 드래그 앤 드롭
  const dz = (id: string, onFiles: (fs: File[]) => void) => {
    const el = $(id) as HTMLElement;
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drag'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); el.classList.remove('drag');
      const fs = Array.from((e as DragEvent).dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
      if (fs.length) onFiles(fs);
    });
  };
  dz('photoDrop', (fs) => void addPhotos(fs));
  dz('refDrop', (fs) => { if (fs[0]) void useReference(fs[0]); });
  $('clearRef').addEventListener('click', () => {
    look = defaultLookParams();
    renderControls();
    if (refUrl) { URL.revokeObjectURL(refUrl); refUrl = null; }
    ($('refPreviewWrap') as HTMLElement).hidden = true;
    ($('refDrop') as HTMLElement).hidden = false;         // 업로드 박스 다시 표시
    showToast('기준 제거됨. 자동보정만 적용됩니다.');
    reprocessAll();
  });
  $('refEdit').addEventListener('click', () => ($('refInput') as HTMLInputElement).click()); // 수정 → 파일 선택 다시 열기
  $('clearAllBtn').addEventListener('click', () => {
    if (!rows.length) return;
    if (!confirm('올린 사진과 보정 내용을 모두 삭제할까요?')) return;
    for (const r of rows) { URL.revokeObjectURL(r.beforeUrl); URL.revokeObjectURL(r.afterUrl); }
    rows = [];
    selectedId = null;
    recomputeAuto();
    renderGrid();
    updateSections();
    renderNudge();
    showToast('사진을 모두 삭제했습니다.');
  });
  // 보정 패널 아코디언 (이 사진만 / 모든 사진 공통)
  document.querySelectorAll<HTMLElement>('.acc-head').forEach((head) => {
    head.addEventListener('click', () => {
      const body = head.parentElement!.querySelector('.acc-body') as HTMLElement;
      const opening = body.hidden;
      body.hidden = !opening;
      head.setAttribute('aria-expanded', String(opening));
      const caret = head.querySelector('.acc-caret');
      if (caret) caret.textContent = opening ? '▾' : '▸';
    });
  });
  const smart = $('smartAuto') as HTMLInputElement;
  smart.addEventListener('change', () => {
    smartAuto = smart.checked;
    recomputeAuto();
    reprocessAll();
  });
  const cmp = $('compareBtn') as HTMLElement;
  const holdOn = (e: Event) => { e.preventDefault(); comparing = true; const r = rows.find((x) => x.id === selectedId); if (r) showOriginal(r); };
  const holdOff = () => { comparing = false; const r = rows.find((x) => x.id === selectedId); if (r) drawFullToCanvas(r); };
  cmp.addEventListener('pointerdown', holdOn);
  cmp.addEventListener('pointerup', holdOff);
  cmp.addEventListener('pointerleave', holdOff);
  cmp.addEventListener('pointercancel', holdOff);
  const gridBtn = $('gridBtn') as HTMLElement;
  gridBtn.addEventListener('click', () => {
    gridOn = !gridOn;
    gridBtn.classList.toggle('on', gridOn);
    const r = rows.find((x) => x.id === selectedId);
    if (r) livePreview(r); // 즉시 반영
  });
  $('downloadOneBtn').addEventListener('click', () => {
    const r = rows.find((x) => x.id === selectedId);
    if (!r) return;
    if (r.blob.size === 0) { showToast('아직 처리 중입니다. 잠시 후 다시 시도하세요.', 'error'); return; }
    saveBlob(r.blob, fileStem(r.file.name) + '-retouched.jpg');
    showToast('다운로드 완료', 'success');
  });
  $('nudgeReset').addEventListener('click', () => {
    const r = rows.find((x) => x.id === selectedId);
    if (!r) return;
    r.nudge = {}; r.geometry = { ...zeroGeometry }; renderNudge(); scheduleFull(r);
  });
  $('downloadBtn').addEventListener('click', async () => {
    const ready = rows.filter((r) => r.blob.size > 0);
    if (ready.length === 0) { showToast('아직 처리 중입니다. 잠시 후 다시 시도하세요.', 'error'); return; }
    setStatus('압축 중…');
    const zip = new JSZip();
    ready.forEach((r, i) => zip.file(`retouched-${String(i + 1).padStart(2, '0')}.jpg`, r.blob));
    const blob = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'portfolio-photos.zip'; a.click();
    setStatus('');
    showToast('전부 다운로드 완료', 'success');
  });
  renderControls();
}

wire();
