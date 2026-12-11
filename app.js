const SHEET_ID = '1AEFC45YgWdBfYdSge1LJldwN9k9qiXC3__Hoo2viRTk', GID = '0';
// URL ứng dụng web Apps Script (cài theo hướng dẫn trong drive-images.gs). Để trống = bỏ qua link thư mục Drive.
const DRIVE_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwMuWnI5yheY6akkZSQ9edU--3mh0iYWFmFRlAUTcM49HbRdkmlteCmM-mZuVWUMUFPpw/exec';
// Vị trí cột trong sheet (A = 0). Sheet chèn/xóa cột thì sửa ở đây.
const COL = { ma: 0, loai: 2, thua: 3, diaChi: 4, dienTich: 5, matTien: 6, dacDiem: 7, phapLy: 8, tinhTrang: 9, gia: 10,
  maps: 12, linkAnh: 13, anhVeTinh: 21, anhSo: 22, anhThucTe: 23 };
// [giá tối đa (tỷ, không gồm), nhãn] — giá ≥ mốc cuối cùng rơi vào "Trên 10 tỷ"
const PRICE_BANDS = [[2, 'Dưới 2 tỷ'], [3, '2 đến 3 tỷ'], [6, '3 đến 6 tỷ'], [10, '6 đến 10 tỷ'], [Infinity, 'Trên 10 tỷ']];

const MAX_PHOTOS = 10; // số ảnh tối đa trên poster (4 ảnh lưới trên + 2 hàng dưới)

const $ = id => document.getElementById(id);
const folderCache = new Map(); // id thư mục Drive -> [{id, name}]
let lots, dataP, renderSeq = 0, cbSeq = 0;
let photos = []; // ảnh trên poster theo thứ tự hiển thị, mỗi ảnh là một data URL

function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

function priceBand(s) {
  const n = parseFloat(String(s).replace(',', '.'));
  return isFinite(n) ? PRICE_BANDS.find(([max]) => n < max)[1] : (String(s).trim() || '—');
}

// Số đo kèm đơn vị: "84.2" → "84,2 m²". Ô ghi không phải số (vd "177+ 480") thì giữ nguyên chữ.
function measure(s, unit) {
  s = String(s || '').trim();
  return s ? (isFinite(s) ? Number(s).toLocaleString('vi-VN') : s) + ' ' + unit : '—';
}

// Link bản đồ lấy từ sheet: chỉ nhận http(s), tự thêm https:// khi sheet ghi thiếu (vd "google.com/maps/...").
function mapLink(s) {
  const raw = String(s || '').trim().split(/\s+/)[0];
  if (!raw.includes('.')) return '';
  try { return new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw).href; } catch { return ''; }
}

const fetchCSV = () => fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${GID}`)
  .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(parseCSV);

// JSONP: nạp bằng thẻ <script> để né CORS, chạy được cả khi mở file trực tiếp. makeUrl nhận tên hàm callback.
const jsonp = makeUrl => new Promise((ok, fail) => {
  const name = '__jsonp' + cbSeq++, s = document.createElement('script');
  const done = () => { delete window[name]; s.remove(); };
  window[name] = res => { done(); ok(res); };
  s.onload = () => { if (window[name]) { done(); fail(new Error('phản hồi không hợp lệ')); } };
  s.onerror = () => { done(); fail(new Error('không kết nối được')); };
  s.src = makeUrl(name);
  document.head.append(s);
});

// Mở file trực tiếp (file://) thì Google chặn CORS nên dùng JSONP gviz.
// shortcut: gviz bỏ trống ô khác kiểu với đa số trong cột (vd Thửa số "BT1"), chạy trang qua http/hosting để có đủ dữ liệu.
const fetchGviz = () => jsonp(cb => `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?gid=${GID}&tqx=responseHandler:${cb}`)
  .then(res => {
    if (res.status === 'error') throw new Error('Google Sheet trả lỗi');
    return res.table.rows.map(r => r.c.map(c => (c ? String(c.f ?? c.v ?? '') : '')));
  });

async function loadData() {
  setStatus('Đang tải dữ liệu Google Sheet...');
  let rows, partial = false;
  try { rows = await fetchCSV(); } catch { rows = await fetchGviz(); partial = true; }
  lots = new Map();
  for (const r of rows) {
    const code = (r[COL.ma] || '').trim().toUpperCase();
    if (/^[A-Z]+\d+$/.test(code)) lots.set(code, r);
  }
  $('codes').innerHTML = [...lots.keys()].map(k => `<option value="${k}">`).join('');
  setStatus(`Đã tải ${lots.size} lô` + (partial ? ' (mở file trực tiếp: vài ô có thể trống)' : ''));
}
const getData = () => (dataP ??= loadData().catch(e => { dataP = null; throw e; }));

function setStatus(msg, err) { $('status').textContent = msg; $('status').classList.toggle('err', !!err); }

const readDataUrl = blob => new Promise((ok, fail) => {
  const fr = new FileReader();
  fr.onload = () => ok(fr.result); fr.onerror = () => fail(fr.error);
  fr.readAsDataURL(blob);
});

// Máy chủ ảnh Drive (lh3) hay trả 429 khi tải nhiều ảnh liền nhau: thử lại vài lần, lỗi khác (403/404) thì thôi.
async function fetchBlob(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url).catch(() => null);
    if (r?.ok) return r.blob();
    if (i === 3 || (r && r.status !== 429 && r.status < 500)) throw new Error(r ? 'HTTP ' + r.status : 'mất mạng');
    await new Promise(ok => setTimeout(ok, 700 * (i + 1)));
  }
}

// Ảnh nào (URL Drive hay File từ máy) cũng đổi sang data URL: chỉ tải một lần, và canvas không bị "bẩn" khi xuất PNG.
// Trả về [các data URL đúng thứ tự, số ảnh không tải được hoặc không phải ảnh].
async function loadPhotos(srcs) {
  const res = await Promise.all(srcs.map(async src => {
    try {
      const blob = src instanceof Blob ? src : await fetchBlob(src);
      return blob.type.startsWith('image/') ? await readDataUrl(blob) : null;
    } catch { return null; }
  }));
  return [res.filter(Boolean), res.filter(x => !x).length];
}

// Chia n ảnh: lưới trên (cạnh bảng thông tin) tối đa 4, còn lại xuống hàng dưới.
// 5 ảnh thì trên 2 dưới 3, vì 4 + 1 sẽ để lại một ảnh dài lẻ loi.
const topCount = n => (n === 5 ? 2 : Math.min(n, 4));
// Hàng dưới: tối đa 4 ảnh một hàng, chia đều số hàng (5 ảnh → 3 + 2, 6 ảnh → 3 + 3).
const bottomCols = r => (r ? Math.ceil(r / Math.ceil(r / 4)) : 1);

// Vẽ lại các ô ảnh theo số ảnh đang có. Chưa có ảnh thì hiện một ô trống để bấm chọn.
function layout() {
  const slot = (data, i) => {
    const d = document.createElement('div');
    d.className = 'slot'; d.tabIndex = 0; d.setAttribute('role', 'button');
    if (data) d.style.backgroundImage = `url("${data}")`; else d.textContent = '＋ Bấm để chọn ảnh từ máy';
    d.setAttribute('aria-label', data ? `Ảnh ${i + 1} – bấm để thay ảnh` : 'Chọn ảnh từ máy');
    d.onclick = () => pick(data ? i : -1);
    d.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d.click(); } };
    return d;
  };
  const els = photos.length ? photos.map(slot) : [slot('', 0)];
  const top = topCount(photos.length) || 1, rest = els.slice(top);
  $('gridTop').dataset.n = top;
  $('gridTop').replaceChildren(...els.slice(0, top));
  $('gridBottom').style.setProperty('--cols', bottomCols(rest.length));
  $('gridBottom').hidden = !rest.length;
  $('gridBottom').replaceChildren(...rest);
}

const FILE_RE = /(?:\/d\/|[?&]id=)([\w-]{20,})/g, FOLDER_RE = /\/folders\/([\w-]{20,})/g;
const matchIds = (s, re) => [...String(s || '').matchAll(re)].map(m => m[1]);
const driveUrl = id => `https://lh3.googleusercontent.com/d/${id}=w1600`;
const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
const isSoName = name => /\b(so|gcn)\b/.test(plain(name)); // "Sổ đỏ.jpg", "so hong 1.jpg", "GCN.png"

async function listFolders(ids) {
  const need = ids.filter(id => !folderCache.has(id));
  if (!need.length) return;
  const res = await jsonp(cb => `${DRIVE_SCRIPT_URL}?ids=${need.join(',')}&callback=${cb}`);
  need.forEach(id => folderCache.set(id, res[id] || []));
}

// Ảnh của lô, theo thứ tự cột: vệ tinh, thực tế, link ảnh, sổ. so = ảnh nên vào ô "Ảnh sổ".
async function lotImages(r) {
  const cols = ['anhVeTinh', 'anhThucTe', 'linkAnh', 'anhSo'].map(k => [k, r[COL[k]]]);
  const folders = [...new Set(cols.flatMap(([, s]) => matchIds(s, FOLDER_RE)))];
  let note = '';
  if (folders.length && !DRIVE_SCRIPT_URL) note = ' (chưa cài DRIVE_SCRIPT_URL nên chưa đọc ảnh trong thư mục Drive)';
  else if (folders.length) await listFolders(folders).catch(e => { note = ` (lỗi đọc thư mục ảnh Drive: ${e.message})`; });
  const seen = new Set(), imgs = [];
  const add = (id, so) => { if (!seen.has(id)) { seen.add(id); imgs.push({ id, so }); } };
  for (const [k, s] of cols) {
    matchIds(s, FILE_RE).forEach(id => add(id, k === 'anhSo'));
    matchIds(s, FOLDER_RE).forEach(f => (folderCache.get(f) || []).forEach(x => add(x.id, isSoName(x.name))));
  }
  return { imgs, note };
}

async function render(code, r) {
  const seq = ++renderSeq;
  const v = k => (r[COL[k]] || '').trim() || '—';
  $('tCode').textContent = code;
  const rows = [['Mã lô', code || '—'], ['Loại hình', v('loai')], ['Thửa số', v('thua')], ['Địa chỉ đất', v('diaChi')],
    ['Diện tích', measure(r[COL.dienTich], 'm²')], ['Mặt tiền', measure(r[COL.matTien], 'm')],
    ['Đặc điểm', v('dacDiem')], ['Pháp lý', v('phapLy')],
    ['Tình trạng', v('tinhTrang')], ['Phân khúc giá', priceBand(r[COL.gia] || '')]];
  $('info').replaceChildren(...rows.map(([k, val]) => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<th></th><td></td>';
    tr.children[0].textContent = k; tr.children[1].textContent = val;
    return tr;
  }));
  // Hàng bản đồ: bấm được trên trang nhưng không đưa vào PNG (ảnh không bấm được link, và link lộ vị trí chính xác của lô).
  const mapRow = $('info').insertRow();
  mapRow.dataset.html2canvasIgnore = 'true';
  mapRow.innerHTML = '<th>Bản đồ</th><td>—</td>';
  const mapUrl = mapLink(r[COL.maps]);
  if (mapUrl) {
    mapRow.cells[1].replaceChildren(Object.assign(document.createElement('a'),
      { href: mapUrl, target: '_blank', rel: 'noopener noreferrer', textContent: 'Google Maps ↗' }));
  }

  photos = []; layout();
  const { imgs, note } = await lotImages(r);
  if (seq !== renderSeq) return null; // đã nạp lô khác trong lúc chờ Drive
  const so = imgs.find(x => x.so), list = imgs.filter(x => x !== so);
  if (so) list.splice(Math.min(3, list.length), 0, so); // ảnh sổ đứng thứ 4: góc dưới-phải của lưới 2×2
  const [datas, failed] = await loadPhotos(list.slice(0, MAX_PHOTOS).map(x => driveUrl(x.id)));
  if (seq !== renderSeq) return null;
  photos = [...datas, ...photos].slice(0, MAX_PHOTOS); // giữ cả ảnh người dùng vừa thêm từ máy trong lúc chờ
  layout();
  if (failed) return ` (${failed} ảnh Drive không tải được, bấm "Nạp mã lô" để thử lại)`;
  if (list.length > MAX_PHOTOS) return ` (thư mục có ${list.length} ảnh, chỉ hiện ${MAX_PHOTOS} ảnh đầu)`;
  return note || (imgs.length ? '' : ' – chưa có ảnh từ Drive, bấm "Chọn ảnh từ máy"');
}

async function load() {
  let code = $('code').value.trim().toUpperCase();
  if (/^\d+$/.test(code)) code = 'SH' + code;
  if (!code) return setStatus('Hãy nhập mã lô', true);
  try { await getData(); } catch (e) { return setStatus('Lỗi tải dữ liệu: ' + e.message, true); }
  const r = lots.get(code);
  if (!r) return setStatus(`Không tìm thấy mã lô ${code}`, true);
  $('code').value = code;
  setStatus(`Đang nạp ${code}...`);
  const note = await render(code, r);
  if (note !== null) setStatus(`Đã nạp thông tin ${code}` + note);
}

async function exportPng() {
  if (!window.html2canvas) return setStatus('Chưa tải được thư viện xuất ảnh (kiểm tra mạng)', true);
  setStatus('Đang xuất ảnh...');
  try {
    await document.fonts.ready;
    const canvas = await html2canvas($('poster'), { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    const a = document.createElement('a');
    a.download = `${$('tCode').textContent || 'lo-dat'}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    setStatus('Đã xuất ' + a.download);
  } catch (e) { setStatus('Lỗi xuất ảnh: ' + e.message, true); }
}

// Chọn ảnh từ máy. pickAt = -1 (nút "Chọn ảnh từ máy" hoặc ô trống): thêm vào cuối.
// pickAt = i (bấm vào ảnh thứ i): thay ảnh đó, chọn nhiều ảnh thì các ảnh sau chèn ngay kế tiếp.
let pickAt = -1;
function pick(i) { pickAt = i; $('picker').click(); }
$('btnPick').onclick = () => {
  if (photos.length >= MAX_PHOTOS) return setStatus(`Đã đủ ${MAX_PHOTOS} ảnh, bấm vào ảnh muốn thay`, true);
  pick(-1);
};
$('picker').onchange = async e => {
  const files = [...e.target.files], at = pickAt, seq = renderSeq;
  e.target.value = '';
  if (!files.length) return;
  const [datas, bad] = await loadPhotos(files);
  if (seq !== renderSeq) return; // đã nạp lô khác trong lúc đọc file
  if (at < 0) photos.push(...datas); else if (datas.length) photos.splice(at, 1, ...datas);
  const cut = photos.length > MAX_PHOTOS;
  photos.length = Math.min(photos.length, MAX_PHOTOS);
  layout();
  setStatus(`Đã thêm ${datas.length} ảnh từ máy` + (bad ? `, ${bad} file không phải ảnh` : '')
    + (cut ? `, poster chỉ giữ ${MAX_PHOTOS} ảnh đầu` : ''), bad > 0);
};

$('btnLoad').onclick = load;
$('code').onkeydown = e => { if (e.key === 'Enter') load(); };
$('btnPng').onclick = exportPng;

render('', []);
getData().catch(e => setStatus('Lỗi tải dữ liệu: ' + e.message, true));

console.assert(JSON.stringify(parseCSV('a,"b,""c""\nd"\r\n1,2')) === JSON.stringify([['a', 'b,"c"\nd'], ['1', '2']]), 'parseCSV');
console.assert(priceBand('4.500') === '3 đến 6 tỷ' && priceBand('10.500') === 'Trên 10 tỷ' && priceBand('3') === '3 đến 6 tỷ'
  && priceBand('Bán buôn') === 'Bán buôn' && measure('84.2', 'm²') === '84,2 m²' && measure('4.23', 'm') === '4,23 m'
  && measure('5..5', 'm') === '5..5 m' && measure('', 'm') === '—', 'priceBand/measure');
console.assert(mapLink('google.com/maps/search/?api=1&query=21.02,105.53') === 'https://google.com/maps/search/?api=1&query=21.02,105.53'
  && mapLink(' https://maps.app.goo.gl/abc \n ghi chú') === 'https://maps.app.goo.gl/abc'
  && mapLink('') === '' && mapLink('chưa có') === '' && mapLink('javascript:alert(1)//a.b') === '', 'mapLink');
console.assert([0, 1, 3, 4, 5, 6, 10].map(topCount).join() === '0,1,3,4,2,4,4'
  && [0, 2, 3, 4, 5, 6].map(bottomCols).join() === '1,2,3,4,3,3', 'topCount/bottomCols');
console.assert(isSoName('Sổ đỏ.jpg') && isSoName('GCN 2.png') && !isSoName('IMG_4256.JPG') && !isSoName('Ve tinh SH2128.png'), 'isSoName');
