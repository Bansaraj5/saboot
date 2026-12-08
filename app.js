/* Saboot: return claim evidence recorder. Runs fully in the browser; nothing is uploaded. */
(() => {
  'use strict';

  // ---------- constants ----------
  const STEPS = [
    { key: 'packet', name: 'Packet बिना खोले', note: 'Packet चारों तरफ़ घुमाकर दिखाएँ, फिर photo लें', use: 'Attachments' },
    { key: 'packet-id', name: 'Packet ID', note: 'Barcode camera के पास लाएँ, Packet ID भरें, photo लें', use: 'Attachments' },
    { key: 'waybill', name: 'Reverse waybill', note: 'Label साफ़ पढ़ा जाए, photo लें', use: 'Reverse Waybill' },
    { key: 'product', name: 'Product हर तरफ़ से', note: 'Packet खोलें, product दिखाएँ, photo लें (एक से ज़्यादा भी)', use: 'Image of product received' },
  ];
  const DEFAULT_TEMPLATE =
    'I have received a wrong return. Sub Order No: {sub_order}, Reverse AWB: {awb}, Packet ID: {packet_id}. ' +
    'The returned packet contained {received} instead of the product I shipped. The packet was {state}. ' +
    'The complete unboxing video with the Packet ID visible is attached. Kindly approve the claim.';
  const MIME_CHOICES = [
    'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4',
    'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
  ];
  const FS_SUPPORTED = 'showDirectoryPicker' in window;

  // ---------- dom ----------
  const $ = (id) => document.getElementById(id);
  const el = {
    tabs: document.querySelectorAll('.tab'),
    views: { record: $('view-record'), pending: $('view-pending'), settings: $('view-settings') },
    accountSelect: $('accountSelect'),
    banner: $('folderBanner'), bannerText: $('folderBannerText'), bannerBtn: $('folderBannerBtn'),
    camera: $('camera'), video: $('video'), canvas: $('canvas'),
    cameraEmpty: $('cameraEmpty'), cameraEmptyText: $('cameraEmptyText'), cameraStartBtn: $('cameraStartBtn'),
    recBadge: $('recBadge'), recTime: $('recTime'),
    stamp: $('stamp'), stampAwb: $('stampAwb'), stampMeta: $('stampMeta'), flash: $('flash'),
    awb: $('awbInput'), recordBtn: $('recordBtn'), recordBtnText: $('recordBtnText'),
    photoBtn: $('photoBtn'), saveBtn: $('saveBtn'), hint: $('hint'),
    steps: $('steps'), thumbs: $('thumbs'),
    packetId: $('packetIdInput'), subOrder: $('subOrderInput'), state: $('stateSelect'),
    issue: $('issueSelect'), received: $('receivedInput'),
    pendingList: $('pendingList'), pendingSub: $('pendingSub'), pendingCount: $('pendingCount'),
    refreshPending: $('refreshPendingBtn'),
    accountList: $('accountList'), accountForm: $('accountForm'), accountName: $('accountNameInput'),
    folderText: $('folderText'), folderPickBtn: $('folderPickBtn'),
    cameraSelect: $('cameraSelect'), soundToggle: $('soundToggle'),
    deadline: $('deadlineInput'), template: $('templateInput'), templateReset: $('templateResetBtn'),
    kit: $('kit'), kitSub: $('kitSub'), kitFields: $('kitFields'), kitFiles: $('kitFiles'), kitPath: $('kitPath'),
    kitClose: $('kitClose'), kitNext: $('kitNext'),
    toast: $('toast'),
  };

  // ---------- settings ----------
  const SETTINGS_KEY = 'saboot.settings.v1';
  const settings = loadSettings();
  function loadSettings() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (_) { s = {}; }
    return {
      accounts: Array.isArray(s.accounts) && s.accounts.length ? s.accounts : ['Account 1'],
      current: s.current || null,
      cameraId: s.cameraId || '',
      sound: s.sound !== false,
      deadline: Number(s.deadline) > 0 ? Number(s.deadline) : 7,
      template: typeof s.template === 'string' && s.template.trim() ? s.template : DEFAULT_TEMPLATE,
    };
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) { /* private mode */ }
  }
  if (!settings.accounts.includes(settings.current)) settings.current = settings.accounts[0];

  // ---------- tiny IndexedDB for the folder handle ----------
  const idb = {
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('saboot', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    },
    async get(k) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const t = db.transaction('kv').objectStore('kv').get(k);
        t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error);
      });
    },
    async set(k, v) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const t = db.transaction('kv', 'readwrite').objectStore('kv').put(v, k);
        t.onsuccess = () => res(); t.onerror = () => rej(t.error);
      });
    },
  };

  // ---------- sound (synthesised, no files) ----------
  let audioCtx = null;
  function ctx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function tone(freq, start, dur, type = 'sine', gain = 0.18) {
    const c = ctx(), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + start);
    g.gain.setValueAtTime(0.0001, c.currentTime + start);
    g.gain.exponentialRampToValueAtTime(gain, c.currentTime + start + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
    o.connect(g).connect(c.destination); o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.02);
  }
  const sound = {
    click() { if (settings.sound) tone(1900, 0, 0.035, 'triangle', 0.12); },
    start() { if (settings.sound) { tone(660, 0, 0.12); tone(990, 0.12, 0.18); } },
    stop() { if (settings.sound) { tone(990, 0, 0.12); tone(660, 0.12, 0.18); } },
    shutter() {
      if (!settings.sound) return;
      const c = ctx(), len = Math.floor(c.sampleRate * 0.07), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8; g.gain.value = 0.5;
      src.buffer = buf; src.connect(f).connect(g).connect(c.destination); src.start();
      tone(3200, 0.075, 0.03, 'square', 0.05);
    },
    done() { if (settings.sound) { tone(784, 0, 0.12); tone(988, 0.1, 0.12); tone(1319, 0.2, 0.25); } },
    error() { if (settings.sound) tone(220, 0, 0.25, 'sawtooth', 0.08); },
  };

  // ---------- helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dmyhms = (d) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const safeName = (s) => String(s).trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').slice(0, 60) || 'Account';
  const cleanCode = (s) => String(s).trim().replace(/\s+/g, '').replace(/[\\/:*?"<>|]+/g, '');
  let toastTimer = null;
  function toast(msg, kind = '') {
    el.toast.textContent = msg; el.toast.className = 'toast' + (kind ? ' is-' + kind : ''); el.toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.toast.hidden = true; }, 3200);
  }
  function setHint(msg, warn = false) { el.hint.textContent = msg; el.hint.classList.toggle('is-warn', warn); }

  // ---------- tabs ----------
  function showView(name) {
    el.tabs.forEach((t) => { const on = t.dataset.view === name; t.classList.toggle('is-active', on); t.setAttribute('aria-selected', on); });
    Object.entries(el.views).forEach(([k, v]) => { v.hidden = k !== name; v.classList.toggle('is-active', k === name); });
    if (name === 'pending') renderPending();
  }
  el.tabs.forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

  // ---------- accounts ----------
  function renderAccounts() {
    el.accountSelect.innerHTML = '';
    settings.accounts.forEach((a) => {
      const o = document.createElement('option'); o.value = a; o.textContent = a; if (a === settings.current) o.selected = true;
      el.accountSelect.appendChild(o);
    });
    el.accountList.innerHTML = '';
    settings.accounts.forEach((a) => {
      const li = document.createElement('li');
      const span = document.createElement('span'); span.textContent = a; li.appendChild(span);
      if (settings.accounts.length > 1) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = 'हटाएँ';
        b.addEventListener('click', () => {
          settings.accounts = settings.accounts.filter((x) => x !== a);
          if (settings.current === a) settings.current = settings.accounts[0];
          saveSettings(); renderAccounts();
        });
        li.appendChild(b);
      }
      el.accountList.appendChild(li);
    });
  }
  el.accountSelect.addEventListener('change', () => {
    if (rec.active) { el.accountSelect.value = settings.current; toast('Recording के दौरान account नहीं बदल सकते', 'err'); return; }
    settings.current = el.accountSelect.value; saveSettings();
  });
  el.accountForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = safeName(el.accountName.value);
    if (!el.accountName.value.trim()) return;
    if (settings.accounts.includes(name)) { toast('ये account पहले से है', 'err'); return; }
    settings.accounts.push(name); settings.current = name; el.accountName.value = '';
    saveSettings(); renderAccounts(); toast(`${name} जोड़ दिया`, 'ok');
  });

  // ---------- folder (File System Access API) ----------
  let rootDir = null;
  let folderState = 'none'; // none | granted | prompt | unsupported
  async function initFolder() {
    if (!FS_SUPPORTED) { folderState = 'unsupported'; renderFolder(); return; }
    try {
      rootDir = await idb.get('rootDir');
      if (rootDir) {
        const p = await rootDir.queryPermission({ mode: 'readwrite' });
        folderState = p === 'granted' ? 'granted' : 'prompt';
      }
    } catch (_) { rootDir = null; folderState = 'none'; }
    renderFolder();
  }
  function renderFolder() {
    if (folderState === 'unsupported') {
      el.banner.hidden = true;
      el.folderText.textContent = 'ये browser सीधे folder में save नहीं कर सकता। Files Downloads में जाएँगी। Chrome में खोलें तो folder चुन सकेंगे।';
      el.folderPickBtn.hidden = true; return;
    }
    if (folderState === 'granted') {
      el.banner.hidden = true;
      el.folderText.textContent = `Files यहाँ save होंगी: ${rootDir.name} / <Account> / Returns / <AWB>_<तारीख>`;
      el.folderPickBtn.textContent = 'Folder बदलें';
    } else if (folderState === 'prompt') {
      el.banner.hidden = false;
      el.bannerText.textContent = `"${rootDir.name}" folder में save करने के लिए Chrome को फिर से permission चाहिए।`;
      el.bannerBtn.textContent = 'Permission दें';
      el.folderText.textContent = `Folder: ${rootDir.name} (permission बाकी)`;
      el.folderPickBtn.textContent = 'Folder बदलें';
    } else {
      el.banner.hidden = false;
      el.bannerText.textContent = 'Files AWB के नाम से अपने आप save हों, इसके लिए एक बार folder चुनें।';
      el.bannerBtn.textContent = 'Folder चुनें';
      el.folderText.textContent = 'अभी कोई folder नहीं चुना। चुने बिना files Downloads में जाएँगी।';
      el.folderPickBtn.textContent = 'Folder चुनें';
    }
  }
  async function pickFolder() {
    try {
      const dir = await window.showDirectoryPicker({ id: 'saboot', mode: 'readwrite', startIn: 'documents' });
      rootDir = dir; folderState = 'granted';
      await idb.set('rootDir', dir);
      renderFolder(); toast(`Folder चुन लिया: ${dir.name}`, 'ok');
    } catch (err) { if (err && err.name !== 'AbortError') toast('Folder नहीं चुना जा सका', 'err'); }
  }
  async function askPermission() {
    if (!rootDir) return pickFolder();
    try {
      const p = await rootDir.requestPermission({ mode: 'readwrite' });
      folderState = p === 'granted' ? 'granted' : 'prompt'; renderFolder();
      if (p === 'granted') toast('Permission मिल गई', 'ok');
    } catch (_) { pickFolder(); }
  }
  el.bannerBtn.addEventListener('click', () => (folderState === 'prompt' ? askPermission() : pickFolder()));
  el.folderPickBtn.addEventListener('click', pickFolder);

  async function ensureDir(parent, name) { return parent.getDirectoryHandle(name, { create: true }); }
  async function writeFile(dir, name, blob) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable(); await w.write(blob); await w.close();
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // ---------- camera ----------
  let stream = null;
  async function startCamera(deviceId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      el.cameraEmptyText.textContent = 'ये browser camera नहीं खोल सकता। Chrome में https वाले link से खोलें।';
      return;
    }
    stopCamera();
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    if (deviceId) video.deviceId = { exact: deviceId };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (err) {
      if (deviceId) { settings.cameraId = ''; saveSettings(); return startCamera(''); }
      el.cameraEmptyText.textContent = err && err.name === 'NotAllowedError'
        ? 'Camera की permission नहीं मिली। Address bar में camera icon दबाकर Allow करें, फिर दोबारा कोशिश करें।'
        : 'कोई camera नहीं मिला। USB webcam लगाएँ या Iriun/iPhone camera चालू करें, फिर दोबारा कोशिश करें।';
      sound.error(); return;
    }
    el.video.srcObject = stream;
    await el.video.play().catch(() => {});
    el.cameraEmpty.hidden = true;
    const track = stream.getVideoTracks()[0];
    const s = track.getSettings();
    if (s.deviceId) { settings.cameraId = s.deviceId; saveSettings(); }
    await fillCameraList(s.deviceId);
    updateButtons();
    track.addEventListener('ended', () => {
      el.cameraEmpty.hidden = false;
      el.cameraEmptyText.textContent = 'Camera बंद हो गया। Cable या Iriun देखें, फिर दोबारा चालू करें।';
      if (rec.active) setHint('Camera रुक गया, video अधूरा है। Stop और Save दबाएँ और दोबारा record करें।', true);
      updateButtons();
    });
  }
  function stopCamera() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
  async function fillCameraList(activeId) {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    el.cameraSelect.innerHTML = '';
    devices.forEach((d, i) => {
      const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Camera ${i + 1}`;
      if (d.deviceId === activeId) o.selected = true; el.cameraSelect.appendChild(o);
    });
  }
  el.cameraStartBtn.addEventListener('click', () => startCamera(settings.cameraId));
  el.cameraSelect.addEventListener('change', () => {
    if (rec.active) { toast('Recording के दौरान camera नहीं बदल सकते', 'err'); el.cameraSelect.value = settings.cameraId; return; }
    settings.cameraId = el.cameraSelect.value; saveSettings(); startCamera(settings.cameraId);
  });
  const cameraLive = () => !!(stream && stream.active && el.video.videoWidth);

  // ---------- watermark drawing ----------
  function drawFrame(canvas, awb, account, packetId) {
    const v = el.video, w = v.videoWidth, h = v.videoHeight;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const c = canvas.getContext('2d');
    c.drawImage(v, 0, 0, w, h);
    const fs = Math.max(14, Math.round(h / 30)), padY = Math.round(fs * 0.55);
    const line1 = `AWB ${awb}   |   ${account}   |   ${dmyhms(new Date())}`;
    const line2 = packetId ? `Packet ID ${packetId}` : '';
    const barH = (line2 ? fs * 2.5 : fs * 1.4) + padY;
    c.fillStyle = 'rgba(20, 27, 46, 0.62)';
    c.fillRect(0, h - barH, w, barH);
    c.fillStyle = '#ffffff';
    c.font = `700 ${fs}px Mukta, system-ui, sans-serif`;
    c.textBaseline = 'alphabetic';
    c.fillText(line1, Math.round(fs * 0.7), line2 ? h - barH + padY / 2 + fs : h - padY - fs * 0.25);
    if (line2) { c.font = `500 ${Math.round(fs * 0.9)}px Mukta, system-ui, sans-serif`; c.fillText(line2, Math.round(fs * 0.7), h - padY * 0.9); }
    c.font = `800 ${Math.round(fs * 0.8)}px Mukta, system-ui, sans-serif`;
    c.textAlign = 'right'; c.fillText('Saboot', w - Math.round(fs * 0.7), Math.round(fs * 1.3)); c.textAlign = 'left';
  }

  // ---------- recording state ----------
  const rec = {
    active: false, recorder: null, chunks: [], mime: '', ext: 'webm',
    startedAt: 0, timer: null, raf: 0,
    awb: '', account: '', date: null,
    step: 0, photos: [], productCount: 0,
  };

  function pickMime() {
    if (!window.MediaRecorder) return '';
    for (const m of MIME_CHOICES) { if (MediaRecorder.isTypeSupported(m)) return m; }
    return '';
  }

  function updateButtons() {
    const awbOk = cleanCode(el.awb.value).length >= 6;
    el.recordBtn.disabled = rec.active ? false : !(cameraLive() && awbOk);
    el.photoBtn.disabled = !rec.active;
    el.saveBtn.disabled = !rec.active;
    el.awb.readOnly = rec.active;
    if (!rec.active) {
      if (!cameraLive()) setHint('पहले camera चालू करें।');
      else if (!awbOk) setHint('Return packet का reverse AWB scan करें या type करें।');
      else setHint('तैयार है। Packet camera के सामने रखें और "Recording शुरू करें" दबाएँ।');
    }
  }
  el.awb.addEventListener('input', updateButtons);
  el.awb.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); updateButtons(); if (!el.recordBtn.disabled) el.recordBtn.focus(); }
  });

  function renderSteps() {
    el.steps.innerHTML = '';
    STEPS.forEach((s, i) => {
      const li = document.createElement('li'); li.className = 'step';
      if (rec.active && i === rec.step) li.classList.add('is-current');
      if (i < rec.step || (s.key === 'product' && rec.productCount > 0)) li.classList.add('is-done');
      const body = document.createElement('div');
      const n = document.createElement('div'); n.className = 'step-name';
      n.textContent = s.key === 'product' && rec.productCount > 0 ? `${s.name} (${rec.productCount})` : s.name;
      const note = document.createElement('div'); note.className = 'step-note'; note.textContent = s.note;
      body.append(n, note); li.appendChild(body); el.steps.appendChild(li);
    });
  }

  async function startRecording() {
    if (!cameraLive()) { toast('Camera चालू नहीं है', 'err'); return; }
    const awb = cleanCode(el.awb.value);
    if (awb.length < 6) { toast('AWB सही नहीं लग रहा', 'err'); return; }
    rec.mime = pickMime();
    if (!rec.mime) { toast('ये browser video record नहीं कर सकता। Chrome इस्तेमाल करें।', 'err'); return; }
    rec.ext = rec.mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    rec.awb = awb; el.awb.value = awb;
    rec.account = settings.current; rec.date = new Date();
    rec.step = 0; rec.photos = []; rec.productCount = 0; rec.chunks = [];
    el.thumbs.innerHTML = '';

    const canvas = el.canvas;
    drawFrame(canvas, rec.awb, rec.account, cleanCode(el.packetId.value));
    const loop = () => { drawFrame(canvas, rec.awb, rec.account, cleanCode(el.packetId.value)); rec.raf = requestAnimationFrame(loop); };
    rec.raf = requestAnimationFrame(loop);
    const out = canvas.captureStream(30);
    try {
      rec.recorder = new MediaRecorder(out, { mimeType: rec.mime, videoBitsPerSecond: 1_500_000 });
    } catch (_) {
      cancelAnimationFrame(rec.raf); toast('Recording शुरू नहीं हो सकी', 'err'); sound.error(); return;
    }
    rec.recorder.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
    rec.recorder.start(1000);
    rec.active = true; rec.startedAt = Date.now();
    rec.timer = setInterval(tick, 500); tick();

    sound.start();
    el.camera.classList.add('is-recording');
    el.recBadge.hidden = false;
    el.stamp.hidden = false; el.stampAwb.textContent = rec.awb;
    el.stampMeta.textContent = `${rec.account} · ${pad(rec.date.getDate())}-${pad(rec.date.getMonth() + 1)}-${rec.date.getFullYear()}`;
    // restart the stamp animation
    el.stamp.style.animation = 'none'; void el.stamp.offsetWidth; el.stamp.style.animation = '';
    el.recordBtn.classList.add('is-recording'); el.recordBtnText.textContent = 'रद्द करें';
    renderSteps(); updateButtons();
    setHint('Recording चल रही है। Checklist के हिसाब से हर step पर "Photo लें" दबाएँ (या Space)।');
    el.photoBtn.focus();
  }

  function tick() {
    const s = Math.floor((Date.now() - rec.startedAt) / 1000);
    el.recTime.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  }

  function stopRecorder() {
    return new Promise((resolve) => {
      if (!rec.recorder || rec.recorder.state === 'inactive') { resolve(); return; }
      rec.recorder.onstop = () => resolve();
      rec.recorder.stop();
    });
  }

  function resetRecordingUi() {
    rec.active = false;
    cancelAnimationFrame(rec.raf); clearInterval(rec.timer);
    el.camera.classList.remove('is-recording');
    el.recBadge.hidden = true; el.stamp.hidden = true;
    el.recordBtn.classList.remove('is-recording'); el.recordBtnText.textContent = 'Recording शुरू करें';
    renderSteps(); updateButtons();
  }

  async function cancelRecording() {
    if (!window.confirm('Recording रद्द करें? ये video और photos save नहीं होंगे।')) return;
    await stopRecorder(); rec.chunks = [];
    rec.photos.forEach((p) => URL.revokeObjectURL(p.url)); rec.photos = []; el.thumbs.innerHTML = '';
    resetRecordingUi(); sound.stop(); toast('Recording रद्द कर दी');
  }

  el.recordBtn.addEventListener('click', () => (rec.active ? cancelRecording() : startRecording()));

  // ---------- photos ----------
  async function takePhoto() {
    if (!rec.active || !cameraLive()) return;
    const step = STEPS[Math.min(rec.step, STEPS.length - 1)];
    if (step.key === 'packet-id' && !el.packetId.value.trim()) {
      toast('Packet ID भरें (न हो तो NA), फिर photo लें', 'err'); sound.error(); el.packetId.focus(); return;
    }
    const shot = document.createElement('canvas');
    drawFrame(shot, rec.awb, rec.account, cleanCode(el.packetId.value));
    const blob = await new Promise((r) => shot.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) { toast('Photo नहीं बन सकी', 'err'); return; }
    let label = step.key;
    if (step.key === 'product') { rec.productCount += 1; label = `product-${rec.productCount}`; }
    const name = `${rec.awb}_${label}.jpg`;
    // replace an earlier photo of the same step, if retaken
    const old = rec.photos.findIndex((p) => p.name === name);
    const photo = { name, label, use: step.use, blob, url: URL.createObjectURL(blob) };
    if (old >= 0) { URL.revokeObjectURL(rec.photos[old].url); rec.photos[old] = photo; } else rec.photos.push(photo);

    sound.shutter();
    el.flash.classList.remove('go'); void el.flash.offsetWidth; el.flash.classList.add('go');
    renderThumbs();
    if (step.key !== 'product') rec.step += 1;
    renderSteps();
    const next = STEPS[Math.min(rec.step, STEPS.length - 1)];
    setHint(next.key === 'product' && rec.productCount > 0
      ? 'और photo चाहिए तो फिर "Photo लें"। सब हो गया तो "Stop और Save" दबाएँ।'
      : `अगला: ${next.name}। ${next.note}।`);
    if (next.key === 'packet-id' && !el.packetId.value.trim()) el.packetId.focus();
  }
  function renderThumbs() {
    el.thumbs.innerHTML = '';
    rec.photos.forEach((p) => {
      const f = document.createElement('figure'); f.className = 'thumb';
      const img = document.createElement('img'); img.src = p.url; img.alt = p.label;
      const cap = document.createElement('figcaption'); cap.textContent = p.label;
      f.append(img, cap); el.thumbs.appendChild(f);
    });
  }
  el.photoBtn.addEventListener('click', takePhoto);
  el.packetId.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.packetId.blur(); if (rec.active) el.photoBtn.focus(); } });
  el.subOrder.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.subOrder.blur(); } });

  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || !rec.active || el.kit.open) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    e.preventDefault(); takePhoto();
  });

  // ---------- save ----------
  function fillTemplate(d) {
    return settings.template
      .replaceAll('{sub_order}', d.subOrder || 'NA')
      .replaceAll('{awb}', d.awb)
      .replaceAll('{packet_id}', d.packetId || 'NA')
      .replaceAll('{received}', d.received || 'a different product')
      .replaceAll('{state}', d.state.toLowerCase())
      .replaceAll('{issue}', d.issue);
  }

  async function saveClaim() {
    if (!rec.active) return;
    const missing = STEPS.filter((s, i) => (s.key === 'product' ? rec.productCount === 0 : i >= rec.step)).map((s) => s.name);
    if (missing.length && !window.confirm(`ये photos अभी बाकी हैं: ${missing.join(', ')}। फिर भी save करें?`)) return;

    el.saveBtn.disabled = true; el.photoBtn.disabled = true;
    await stopRecorder();
    const videoBlob = new Blob(rec.chunks, { type: rec.mime.split(';')[0] });
    const date = rec.date;
    const folderName = `${rec.awb}_${ymd(date)}`;
    const deadline = new Date(date); deadline.setDate(deadline.getDate() + settings.deadline);
    const d = {
      awb: rec.awb, account: rec.account,
      subOrder: cleanCode(el.subOrder.value), packetId: cleanCode(el.packetId.value) || 'NA',
      state: el.state.value, issue: el.issue.value, received: el.received.value.trim(),
    };
    const description = fillTemplate(d).slice(0, 1000);
    const videoName = `${rec.awb}_unboxing.${rec.ext}`;
    const product = rec.photos.filter((p) => p.label.startsWith('product'));
    const waybill = rec.photos.find((p) => p.label === 'waybill');
    const extras = rec.photos.filter((p) => p.label === 'packet' || p.label === 'packet-id');

    const txt = [
      'Saboot claim details',
      `Account: ${d.account}`,
      `Recorded: ${dmyhms(date)}`,
      `Claim deadline: ${pad(deadline.getDate())}-${pad(deadline.getMonth() + 1)}-${deadline.getFullYear()} (${settings.deadline} days)`,
      '',
      `Issue: ${d.issue}`,
      `Sub Order Number: ${d.subOrder || '(भरना बाकी)'}`,
      `AWB Number: ${d.awb}`,
      `State of the packet: ${d.state}`,
      `Packet ID: ${d.packetId}`,
      `Image of product received: ${product.map((p) => p.name).join(', ') || '(नहीं ली)'}`,
      `Reverse Waybill: ${waybill ? waybill.name : '(नहीं ली)'}`,
      `Unpacking Video: ${videoName}`,
      `Attachments: ${extras.map((p) => p.name).join(', ') || '-'}`,
      '',
      'Description:',
      description,
      '',
    ].join('\r\n');
    const txtBlob = new Blob([txt], { type: 'text/plain;charset=utf-8' });

    const files = [
      { name: videoName, blob: videoBlob, use: 'Unpacking Video' },
      ...product.map((p) => ({ name: p.name, blob: p.blob, use: 'Image of product received' })),
      ...(waybill ? [{ name: waybill.name, blob: waybill.blob, use: 'Reverse Waybill' }] : []),
      ...extras.map((p) => ({ name: p.name, blob: p.blob, use: 'Attachments' })),
      { name: `${rec.awb}_claim.txt`, blob: txtBlob, use: 'Fields और Description, copy के लिए' },
    ];

    let where = '';
    let savedToFolder = false;
    if (rootDir && folderState === 'granted') {
      try {
        const acc = await ensureDir(rootDir, safeName(d.account));
        const returns = await ensureDir(acc, 'Returns');
        const dir = await ensureDir(returns, folderName);
        for (const f of files) await writeFile(dir, f.name, f.blob);
        where = `${rootDir.name} / ${safeName(d.account)} / Returns / ${folderName}`;
        savedToFolder = true;
      } catch (err) {
        console.error(err);
        toast('Folder में save नहीं हुआ, files Downloads में भेज रहे हैं', 'err');
      }
    }
    if (!savedToFolder) {
      for (const f of files) { downloadBlob(f.blob, f.name); await new Promise((r) => setTimeout(r, 350)); }
      where = 'Downloads folder (हर file का नाम AWB से शुरू होता है)';
    }

    resetRecordingUi();
    sound.done();
    toast(`Save हो गया: ${rec.awb}`, 'ok');
    openKit(d, description, files, where);
    refreshPendingCount();
  }
  el.saveBtn.addEventListener('click', saveClaim);

  // ---------- claim kit ----------
  function openKit(d, description, files, where) {
    el.kitSub.textContent = `AWB ${d.awb} · ${d.account}`;
    el.kitPath.textContent = where;
    const rows = [
      ['Issue', d.issue],
      ['Sub Order Number', d.subOrder],
      ['AWB Number', d.awb],
      ['State of the packet', d.state],
      ['Packet ID', d.packetId],
      ['Description', description],
    ];
    el.kitFields.innerHTML = '';
    rows.forEach(([name, value]) => {
      const box = document.createElement('div'); box.className = 'kit-field';
      const n = document.createElement('div'); n.className = 'kit-field-name'; n.textContent = name;
      const v = document.createElement('div'); v.className = 'kit-field-value' + (name === 'Description' ? ' is-long' : '');
      v.textContent = value || '(खाली, Meesho पर खुद भरें)';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-small btn-ghost'; b.textContent = 'Copy';
      b.disabled = !value;
      b.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(value); box.classList.add('is-copied'); b.textContent = 'Copied'; }
        catch (_) { toast('Copy नहीं हुआ, हाथ से select करें', 'err'); }
      });
      box.append(n, v, b);
      if (name === 'Description') { const c = document.createElement('div'); c.className = 'kit-count'; c.textContent = `${value.length} / 1000 अक्षर`; box.appendChild(c); }
      el.kitFields.appendChild(box);
    });
    el.kitFiles.innerHTML = '';
    files.forEach((f) => {
      const li = document.createElement('li');
      const n = document.createElement('span'); n.className = 'kit-file-name'; n.textContent = f.name;
      const u = document.createElement('span'); u.className = 'kit-file-use'; u.textContent = f.use;
      li.append(n, u); el.kitFiles.appendChild(li);
    });
    el.kit.showModal();
  }
  function nextReturn() {
    el.kit.close();
    rec.photos.forEach((p) => URL.revokeObjectURL(p.url)); rec.photos = []; rec.productCount = 0; rec.step = 0;
    el.thumbs.innerHTML = '';
    el.awb.value = ''; el.packetId.value = ''; el.subOrder.value = ''; el.received.value = '';
    el.state.selectedIndex = 0; el.issue.selectedIndex = 0;
    renderSteps(); updateButtons(); el.awb.focus();
  }
  el.kitClose.addEventListener('click', () => el.kit.close());
  el.kitNext.addEventListener('click', nextReturn);

  // ---------- pending claims (reads the folder) ----------
  async function scanPending() {
    if (!rootDir || folderState !== 'granted') return null;
    const items = [];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    for await (const [accName, accHandle] of rootDir.entries()) {
      if (accHandle.kind !== 'directory') continue;
      let returns;
      try { returns = await accHandle.getDirectoryHandle('Returns'); } catch (_) { continue; }
      for await (const [name, h] of returns.entries()) {
        if (h.kind !== 'directory') continue;
        const m = name.match(/^(.+)_(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) continue;
        const got = new Date(Number(m[2]), Number(m[3]) - 1, Number(m[4]));
        const due = new Date(got); due.setDate(due.getDate() + settings.deadline);
        const left = Math.round((due - today) / 86400000);
        let count = 0; for await (const _ of h.keys()) count += 1; // eslint-disable-line no-unused-vars
        items.push({ awb: m[1], account: accName, got, due, left, count });
      }
    }
    items.sort((a, b) => a.left - b.left);
    return items;
  }
  async function renderPending() {
    el.pendingList.innerHTML = '';
    if (folderState === 'unsupported') { el.pendingList.innerHTML = '<div class="empty"><strong>ये list Chrome में चलती है</strong>इस browser में folder पढ़ा नहीं जा सकता।</div>'; return; }
    if (folderState !== 'granted') {
      const e = document.createElement('div'); e.className = 'empty';
      e.innerHTML = '<strong>पहले save folder चुनें</strong>Folder चुनने के बाद यहाँ बाकी claims दिखेंगे।';
      const b = document.createElement('button'); b.className = 'btn btn-small btn-ink'; b.type = 'button'; b.style.marginTop = '12px';
      b.textContent = folderState === 'prompt' ? 'Permission दें' : 'Folder चुनें';
      b.addEventListener('click', async () => { await (folderState === 'prompt' ? askPermission() : pickFolder()); renderPending(); });
      e.appendChild(b); el.pendingList.appendChild(e); return;
    }
    const items = await scanPending();
    if (!items || !items.length) {
      el.pendingList.innerHTML = '<div class="empty"><strong>कोई claim बाकी नहीं</strong>नया return record करें तो यहाँ दिखेगा।</div>';
      setCount(0); return;
    }
    items.forEach((it) => {
      const row = document.createElement('div');
      row.className = 'pending-row ' + (it.left < 0 ? 'is-late' : it.left <= 1 ? 'is-urgent' : it.left <= 3 ? 'is-soon' : 'is-ok');
      const days = document.createElement('div'); days.className = 'days';
      days.innerHTML = it.left < 0 ? `${-it.left}<small>दिन ऊपर हो गए</small>` : it.left === 0 ? 'आज<small>आख़िरी दिन</small>' : `${it.left}<small>दिन बचे</small>`;
      const info = document.createElement('div');
      const a = document.createElement('div'); a.className = 'pending-awb'; a.textContent = it.awb;
      const meta = document.createElement('div'); meta.className = 'pending-meta';
      meta.textContent = `${it.account} · return ${pad(it.got.getDate())}-${pad(it.got.getMonth() + 1)} · ${it.count} files`;
      info.append(a, meta);
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-small btn-ghost'; btn.textContent = 'AWB copy करें';
      btn.addEventListener('click', async () => { try { await navigator.clipboard.writeText(it.awb); toast('AWB copy हो गया', 'ok'); } catch (_) { /* ignore */ } });
      row.append(days, info, btn); el.pendingList.appendChild(row);
    });
    setCount(items.length);
  }
  function setCount(n) { el.pendingCount.hidden = !n; el.pendingCount.textContent = n; }
  async function refreshPendingCount() { try { const items = await scanPending(); if (items) setCount(items.length); } catch (_) { /* ignore */ } }
  el.refreshPending.addEventListener('click', renderPending);

  // ---------- settings inputs ----------
  el.soundToggle.checked = settings.sound;
  el.soundToggle.addEventListener('change', () => { settings.sound = el.soundToggle.checked; saveSettings(); });
  el.deadline.value = settings.deadline;
  el.deadline.addEventListener('change', () => {
    const n = Math.min(60, Math.max(1, Number(el.deadline.value) || 7)); el.deadline.value = n; settings.deadline = n; saveSettings();
  });
  el.template.value = settings.template;
  el.template.addEventListener('change', () => { settings.template = el.template.value.trim() || DEFAULT_TEMPLATE; saveSettings(); });
  el.templateReset.addEventListener('click', () => { settings.template = DEFAULT_TEMPLATE; el.template.value = DEFAULT_TEMPLATE; saveSettings(); });

  // click sound on every button press (photo/record have their own sounds)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b === el.photoBtn || b === el.recordBtn || b === el.saveBtn) return;
    sound.click();
  }, true);

  window.addEventListener('beforeunload', (e) => { if (rec.active) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- boot ----------
  renderAccounts(); renderSteps(); updateButtons();
  initFolder().then(refreshPendingCount);
  // start the camera on load only if permission was already given, so no surprise prompt
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'camera' }).then((p) => { if (p.state === 'granted') startCamera(settings.cameraId); }).catch(() => {});
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
