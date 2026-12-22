/* Saboot: return claim evidence recorder. Runs fully in the browser; nothing is uploaded. */
(() => {
  'use strict';

  // ---------- constants ----------
  const STEPS = [
    {key:'barcode-image',name:'Barcode Image',note:'Show the barcode clearly'},
    {key:'reverse-waybill',name:'Reverse Waybill',note:'Show the reverse shipping label'},
    {key:'image-of-product-received',name:'Image of product received',note:'Show the received product'}
  ];
  const DEFAULT_TEMPLATE =
    '{issue}. Sub Order No: {sub_order}, Reverse AWB: {awb}, Packet ID: {packet_id}. ' +
    'Received: {received}. The packet was {state}. ' +
    'The complete unboxing video with the Packet ID visible is attached. Kindly approve the claim.';
  const MIME_CHOICES = [
    'video/mp4;codecs=avc1', 'video/mp4', 'video/mp4;codecs=avc1.420028',
    'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
  ];
  const FS_SUPPORTED = 'showDirectoryPicker' in window;
  const PRESETS = {
    small: { height: 480, mbps: 0.6, fps: 24 },
    standard: { height: 720, mbps: 2.5, fps: 25 },
    high: { height: 1080, mbps: 4.5, fps: 25 },
  };

  // ---------- dom ----------
  const $ = (id) => document.getElementById(id);
  const el = {
    tabs: document.querySelectorAll('.seg[data-view]'),
    accountAvatar: $('accountAvatar'), progressText: $('progressText'), progressBar: $('progressBar'),
    views: { record: $('view-record'), pending: $('view-pending'), settings: $('view-settings'), analytics: $('view-analytics') },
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
    qualityChip: $('qualityChip'), qualityEstimate: $('qualityEstimate'), qualityCard: $('qualityCard'),
    presets: document.querySelectorAll('.preset'), resSelect: $('resSelect'),
    bitrateInput: $('bitrateInput'), bitrateValue: $('bitrateValue'), fpsSelect: $('fpsSelect'),
    signInBtn: $('signInBtn'), userChip: $('userChip'), userPhoto: $('userPhoto'), userInitial: $('userInitial'),
    cloudStatus: $('cloudStatus'), cloudText: $('cloudText'), cloudSignInBtn: $('cloudSignInBtn'), cloudSignOutBtn: $('cloudSignOutBtn'),
    cloudCard: $('cloudCard'), pendingFilter: document.querySelectorAll('#pendingFilter .seg'),
    countPending: $('countPending'), countFiled: $('countFiled'),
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
      antiFlicker: ['50-100','auto'].includes(s.antiFlicker) ? s.antiFlicker : '50-50',
      sound: s.sound !== false,
      deadline: Number(s.deadline) > 0 ? Number(s.deadline) : 7,
      template: typeof s.template === 'string' && s.template.trim() ? s.template : DEFAULT_TEMPLATE,
      quality: normQuality(s.quality),
    };
  }
  function normQuality(q) {
    const d = { preset: 'high', ...PRESETS.high };
    if (!q || typeof q !== 'object') return d;
    // Upgrade only unchanged legacy presets; preserve custom and small-file preferences.
    if (q.preset === 'standard' && Number(q.height) === 720 && Number(q.mbps) === 1.5 && Number(q.fps) === 30) return { ...d };
    if (q.preset === 'high' && Number(q.height) === 1080 && Number(q.mbps) === 3 && Number(q.fps) === 30) return { ...d };
    if (q.preset === 'high' && Number(q.height) === 1080 && Number(q.mbps) === 4.5 && Number(q.fps) === 30) return { ...d };
    if (q.preset === 'standard' && Number(q.height) === 720 && Number(q.mbps) === 2.5 && Number(q.fps) === 30) return { preset: 'standard', ...PRESETS.standard };
    const height = [480, 720, 1080].includes(Number(q.height)) ? Number(q.height) : d.height;
    const mbps = Math.min(5, Math.max(0.3, Number(q.mbps) || d.mbps));
    const fps = [15, 24, 25, 30].includes(Number(q.fps)) ? Number(q.fps) : d.fps;
    const preset = ['small', 'standard', 'high', 'custom'].includes(q.preset) ? q.preset : 'custom';
    return { preset, height, mbps: Math.round(mbps * 10) / 10, fps };
  }
  function saveSettings(fromCloud) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) { /* private mode */ }
    if (!fromCloud) { try { queueCloudPush(); } catch (_) { /* cloud not ready yet */ } }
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
        t.onsuccess = () => {db.close();res(t.result)}; t.onerror = () => {db.close();rej(t.error)};
      });
    },
    async set(k, v) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx=db.transaction('kv','readwrite'); tx.objectStore('kv').put(v,k);
        tx.oncomplete=()=>{db.close();res()};tx.onerror=()=>{db.close();rej(tx.error)};tx.onabort=()=>{db.close();rej(tx.error)};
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
    if (!el.toast) { console.warn(msg); setHint(msg); return; }
    el.toast.textContent = msg; el.toast.className = 'toast' + (kind ? ' is-' + kind : ''); el.toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.toast.hidden = true; }, 3200);
  }
  function setHint(msg, warn = false) { el.hint.textContent = msg; el.hint.classList.toggle('is-warn', warn); }

  // ---------- tabs ----------
  let currentView = 'record';
  function showView(name) {
    if (name !== 'record' && rec.active && !rec.finished) { toast('Keep the camera view open until the video is stopped.', 'err'); return; }
    currentView = name;
    if(name!=='record') document.body.classList.remove('focus-mode');
    el.tabs.forEach((t) => { const on = t.dataset.view === name; t.classList.toggle('is-active', on); t.setAttribute('aria-selected', on); });
    Object.entries(el.views).forEach(([k, v]) => { v.hidden = k !== name; v.classList.toggle('is-active', k === name); });
    if (name === 'pending') renderPending();
    if(name === 'analytics') renderAnalytics();
  }
  el.tabs.forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

  // ---------- accounts ----------
  function renderAvatar() {
    const n = (settings.current || 'A').trim();
    el.accountAvatar.textContent = (n.match(/[A-Za-z0-9]/) || ['A'])[0].toUpperCase();
  }
  function renderAccounts() {
    renderAvatar();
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
        const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Remove';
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
    if (rec.active) { el.accountSelect.value = settings.current; toast('You can’t change the account while recording', 'err'); return; }
    settings.current = el.accountSelect.value; saveSettings(); renderAvatar();
  });
  el.accountForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = safeName(el.accountName.value);
    if (!el.accountName.value.trim()) return;
    if (settings.accounts.includes(name)) { toast('That account already exists', 'err'); return; }
    settings.accounts.push(name); settings.current = name; el.accountName.value = '';
    saveSettings(); renderAccounts(); toast(`Added ${name}`, 'ok');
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
      el.folderText.textContent = 'Download the evidence ZIP. Chrome also supports saving to a selected folder.';
      el.folderPickBtn.hidden = true; return;
    }
    if (folderState === 'granted') {
      el.banner.hidden = true;
      el.folderText.textContent = `Files are saved to ${rootDir.name} / <Account> / Returns / <AWB>_<date>`;
      el.folderPickBtn.textContent = 'Change folder';
    } else if (folderState === 'prompt') {
      el.banner.hidden = false;
      el.bannerText.textContent = `Chrome needs your permission again to save to "${rootDir.name}".`;
      el.bannerBtn.textContent = 'Allow access';
      el.folderText.textContent = `Folder: ${rootDir.name} (needs permission)`;
      el.folderPickBtn.textContent = 'Change folder';
    } else {
      el.banner.hidden = false;
      el.bannerText.textContent = 'Choose a folder once, and every file saves there automatically, named by AWB.';
      el.bannerBtn.textContent = 'Choose folder';
      el.folderText.textContent = 'No folder chosen. Download the evidence ZIP after recording.';
      el.folderPickBtn.textContent = 'Choose folder';
    }
  }
  async function pickFolder() {
    try {
      const dir = await window.showDirectoryPicker({ id: 'saboot', mode: 'readwrite', startIn: 'documents' });
      rootDir = dir; folderState = 'granted';
      await idb.set('rootDir', dir);
      renderFolder(); toast(`Saving to ${dir.name}`, 'ok');
    } catch (err) { if (err && err.name !== 'AbortError') toast('Couldn’t open that folder', 'err'); }
  }
  async function askPermission() {
    if (!rootDir) return pickFolder();
    try {
      const p = await rootDir.requestPermission({ mode: 'readwrite' });
      folderState = p === 'granted' ? 'granted' : 'prompt'; renderFolder();
      if (p === 'granted') toast('Access allowed', 'ok');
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
  let stream = null, cameraOpening = false, focusBusy = false, opticsMessage = '', flickerMessage = '';
  const cameraTrack = () => stream?.getVideoTracks()[0];
  function getCameraCapabilities(track) {
    try { return track?.getCapabilities?.() || {}; } catch (_) { return {}; }
  }
  function getCameraSettings(track) {
    try { return track?.getSettings?.() || {}; } catch (_) { return {}; }
  }
  function hasMode(caps, key, mode) {
    return Array.isArray(caps[key]) && caps[key].includes(mode);
  }
  function exposureTarget(lightingMode) {
    // Image Capture API exposureTime is in units of 100 microseconds.
    return lightingMode === '50-50' ? 200 : lightingMode === '50-100' ? 100 : null;
  }
  function canSetExposure(caps, target) {
    const range = caps.exposureTime;
    if (target === null || !hasMode(caps, 'exposureMode', 'manual') || !(hasMode(caps, 'exposureMode', 'continuous') || hasMode(caps, 'exposureMode', 'single-shot')) || !range || !Number.isFinite(range.min) || !Number.isFinite(range.max)) return false;
    if (target < range.min || target > range.max) return false;
    const step = Number(range.step);
    if (step > 0) {
      const nearest = range.min + Math.round((target - range.min) / step) * step;
      if (Math.abs(nearest - target) > Math.max(1, target * 0.01)) return false;
    }
    return true;
  }
  function getRecordingFps(quality, lightingMode, sourceFps) {
    const requested = lightingMode === 'auto' ? quality.fps : Math.min(25, quality.fps);
    return Number(sourceFps) > 0 ? Math.min(requested, Number(sourceFps)) : requested;
  }
  async function applyOptics(track, mode, lightingMode = settings.antiFlicker) {
    const caps = getCameraCapabilities(track);
    const target = exposureTarget(lightingMode);
    if (!track?.applyConstraints) return target === null ? 'Auto exposure' : '50 Hz shutter control unavailable; use camera anti-flicker setting';
    const advanced = [];
    if (mode && hasMode(caps, 'focusMode', mode)) advanced.push({ focusMode: mode });
    if (hasMode(caps, 'whiteBalanceMode', 'continuous')) advanced.push({ whiteBalanceMode: 'continuous' });
    // Preserve video quality preferences and other unrelated camera constraints.
    const base = { ...(track.getConstraints?.() || {}) };
    const opticalKeys = ['focusMode', 'exposureMode', 'exposureTime', 'whiteBalanceMode'];
    opticalKeys.forEach(key => delete base[key]);
    base.advanced = (base.advanced || []).map(option => {
      const copy = { ...option }; opticalKeys.forEach(key => delete copy[key]); return copy;
    }).filter(option => Object.keys(option).length);
    const apply = async (options) => {
      await track.applyConstraints({ ...base, advanced: [...base.advanced, ...options] });
    };
    const auto = [...advanced];
    if (hasMode(caps, 'exposureMode', 'continuous')) auto.push({ exposureMode: 'continuous' });
    else if (hasMode(caps, 'exposureMode', 'single-shot')) auto.push({ exposureMode: 'single-shot' });
    if (canSetExposure(caps, target)) {
      try {
        await apply([...advanced, { exposureMode: 'manual', exposureTime: target }]);
        const active = getCameraSettings(track);
        // Advanced constraints may be silently ignored, so verify against actual camera settings.
        if (active.exposureMode === 'manual' && Number.isFinite(active.exposureTime) && Math.abs(active.exposureTime - target) <= Math.max(1, target * 0.01)) {
          return '50 Hz shutter verified · 1/' + (target === 200 ? '50' : '100') + ' s (check brightness)';
        }
      } catch (_) { /* incompatible hardware: return to automatic exposure */ }
    }
    // An unsupported or unverified fixed shutter must not leave the camera underexposed.
    await apply(auto);
    const active = getCameraSettings(track);
    if (target === null) return active.exposureMode === 'continuous' ? 'Auto exposure' : 'Exposure managed by camera/driver';
    return '50 Hz shutter not verified · use 50 Hz anti-flicker in camera app/driver';
  }
  const cameraLive = () => !!(stream && stream.active && cameraTrack()?.readyState !== 'ended' && el.video.readyState >= 2 && el.video.videoWidth && el.video.videoHeight);
  function updateCameraStatus() {
    const track = cameraTrack(), live = cameraLive();
    const caps = getCameraCapabilities(track), s = getCameraSettings(track);
    const status = $('cameraQualityStatus'), btn = $('refocusBtn'), lighting = $('antiFlickerSelect');
    if (lighting) { lighting.value = settings.antiFlicker; lighting.disabled = cameraOpening || focusBusy || rec.active; }
    if (btn) {
      btn.disabled = !live || focusBusy || cameraOpening || (rec.active && !rec.finished);
      btn.textContent = focusBusy ? 'Focusing…' : 'Refocus camera';
    }
    if (status) {
      const dim = live ? el.video.videoWidth + ' × ' + el.video.videoHeight : '';
      const fps = Number(s.frameRate) > 0 ? ' · ' + Math.round(s.frameRate) + ' FPS camera' : '';
      const fallback = live && Math.min(el.video.videoWidth, el.video.videoHeight) < settings.quality.height ? ' · Camera resolution below selected recording quality' : '';
      status.textContent = live ? dim + fps + ' · ' + (opticsMessage || (hasMode(caps,'focusMode','continuous') ? 'Continuous autofocus available' : 'Focus managed by camera/driver')) + (flickerMessage ? ' · ' + flickerMessage : '') + fallback : (cameraOpening ? 'Starting camera…' : 'Camera off');
    }
    const q = rec.active && rec.quality ? rec.quality : settings.quality;
    if (live) {
      const actual = rec.active && rec.outputWidth ? { width: rec.outputWidth, height: rec.outputHeight } : recordingDimensions(el.video.videoWidth, el.video.videoHeight, q.height);
      const actualFPS = rec.active ? q.fps : getRecordingFps(q, settings.antiFlicker, s.frameRate);
      $('hudQuality').textContent = actual.width + ' × ' + actual.height + ' / ≤' + Math.round(actualFPS) + ' FPS';
      if (!rec.active) $('liveSize').textContent = 'CAM · ' + el.video.videoWidth + ' × ' + el.video.videoHeight;
    }
  }
  async function configureAutomaticOptics(track) {
    const caps = getCameraCapabilities(track);
    const continuous = hasMode(caps, 'focusMode', 'continuous');
    try {
      const result = await applyOptics(track, continuous ? 'continuous' : null);
      if (track !== cameraTrack()) return;
      flickerMessage = result;
      opticsMessage = continuous ? (getCameraSettings(track).focusMode === 'continuous' ? 'Continuous autofocus enabled' : 'Continuous autofocus requested') : 'Focus managed by camera/driver';
    } catch (_) {
      if (track === cameraTrack()) { opticsMessage = 'Focus controlled by camera/driver'; flickerMessage = 'Camera exposure control unavailable'; }
    }
  }
  async function refocusCamera() {
    if (!cameraLive() || focusBusy || cameraOpening || (rec.active && !rec.finished)) return;
    const track = cameraTrack(), caps = getCameraCapabilities(track);
    const single = hasMode(caps, 'focusMode', 'single-shot'), continuous = hasMode(caps, 'focusMode', 'continuous');
    if (!single && !continuous) {
      toast('This camera does not expose focus controls. Move the label back slightly, improve lighting, or use the camera app to focus.', 'err');
      return;
    }
    focusBusy = true; updateCameraStatus(); updateButtons();
    try {
      if (single) {
        flickerMessage = await applyOptics(track, 'single-shot');
        await new Promise(resolve => setTimeout(resolve, 900));
      }
      if (continuous && track === cameraTrack()) flickerMessage = await applyOptics(track, 'continuous');
      if (track === cameraTrack()) {
        opticsMessage = continuous ? (getCameraSettings(track).focusMode === 'continuous' ? 'Continuous autofocus enabled' : 'Continuous autofocus requested') : 'Single-shot autofocus requested';
        toast('Focus requested. Check that the label is sharp before recording.');
      }
    } catch (_) { toast('Camera focus could not be changed. Adjust the camera or move the parcel.', 'err'); }
    finally { focusBusy = false; updateCameraStatus(); updateButtons(); }
  }
  async function startCamera(deviceId) {
    if (cameraOpening || focusBusy || rec.active) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      el.cameraEmptyText.textContent = 'This browser can’t open the camera. Open Saboot in Chrome from its https link.';
      return;
    }
    cameraOpening = true; opticsMessage = ''; flickerMessage = '';
    stopCamera(); el.cameraEmpty.hidden = false; el.cameraStartBtn.disabled = true; el.cameraSelect.disabled = true;
    updateCameraStatus(); updateButtons();
    const preferredFPS = settings.antiFlicker === 'auto' ? Math.max(25, settings.quality.fps) : 25;
    const preferred = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: preferredFPS } };
    const video = deviceId ? { ...preferred, deviceId: { exact: deviceId } } : preferred;
    try {
      try { stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); }
      catch (err) {
        if (!deviceId || !['NotFoundError', 'OverconstrainedError'].includes(err?.name)) throw err;
        stream = await navigator.mediaDevices.getUserMedia({ video: preferred, audio: false });
      }
      const track = cameraTrack();
      if (!track) throw new Error('No active camera track');
      track.addEventListener('ended', () => {
        if (track !== cameraTrack()) return;
        el.cameraEmpty.hidden = false;
        el.cameraEmptyText.textContent = 'The camera disconnected. Check the cable or Iriun, then turn it on again.';
        if (rec.active && !rec.finished) { rec.interrupted = true; toast('Camera disconnected. Stop & save, then verify playback.', 'err'); }
        updateCameraStatus(); updateButtons();
      });
      el.video.srcObject = stream;
      await el.video.play();
      el.cameraEmpty.hidden = true;
      const s = getCameraSettings(track);
      if (s.deviceId) { settings.cameraId = s.deviceId; saveSettings(); }
      await configureAutomaticOptics(track);
      await fillCameraList(s.deviceId).catch(() => {});
      if(currentView==='record'&&!rec.active&&!rec.awaitingNext)el.awb.focus();
    } catch (err) {
      stopCamera(); el.cameraEmpty.hidden = false;
      el.cameraEmptyText.textContent = err?.name === 'NotAllowedError'
        ? 'Camera access is blocked. Click the camera icon in the address bar, choose Allow, then try again.'
        : 'Could not start the camera. Check its connection and close other camera apps.';
      sound.error();
    } finally {
      cameraOpening = false; el.cameraStartBtn.disabled = false; el.cameraSelect.disabled = false;
      updateCameraStatus(); updateButtons();
    }
  }
  function stopCamera() {
    if (stream) { const old = stream; stream = null; old.getTracks().forEach(t => t.stop()); }
    el.video.srcObject = null;
  }
  async function fillCameraList(activeId) {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    el.cameraSelect.innerHTML = '';
    devices.forEach((d, i) => {
      const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Camera ${i + 1}`;
      if (d.deviceId === activeId) o.selected = true; el.cameraSelect.appendChild(o);
    });
  }
  el.cameraStartBtn.addEventListener('click', () => { if(rec.active) {toast('Save or cancel the interrupted recording first','err');return;} startCamera(settings.cameraId); });
  el.cameraSelect.addEventListener('change', () => {
    if (rec.active || cameraOpening || focusBusy) { toast('Finish the current camera operation first', 'err'); el.cameraSelect.value = settings.cameraId; return; }
    settings.cameraId = el.cameraSelect.value; saveSettings(); startCamera(settings.cameraId);
  });
  $('refocusBtn')?.addEventListener('click', refocusCamera);
  $('antiFlickerSelect')?.addEventListener('change', async (event) => {
    if (rec.active || cameraOpening || focusBusy) { updateCameraStatus(); return; }
    if (!['50-50','50-100','auto'].includes(event.target.value)) return;
    settings.antiFlicker = event.target.value; saveSettings(); updateCameraStatus();
    if (cameraLive()) await startCamera(settings.cameraId);
  });
  ['loadeddata', 'resize', 'playing'].forEach(event => el.video.addEventListener(event, () => { updateCameraStatus(); updateButtons(); }));

  // ---------- watermark drawing ----------
  function recordingDimensions(width, height, target) {
    // Keep the genuine aspect ratio for landscape or portrait cameras; never upscale.
    const scale = target ? Math.min(1, target / Math.min(width, height)) : 1;
    return { width: Math.max(2, Math.floor(width * scale / 2) * 2), height: Math.max(2, Math.floor(height * scale / 2) * 2) };
  }
  function drawFrame(canvas, awb, account, packetId, targetH, fixedSize) {
    const v = el.video;
    const { width: w, height: h } = fixedSize || recordingDimensions(v.videoWidth, v.videoHeight, targetH);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const c = canvas.getContext('2d', { alpha: false });
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    // Only resize native camera pixels. No sharpening, filters, or fabricated detail.
    const scale = Math.min(1, w / v.videoWidth, h / v.videoHeight);
    const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
    if (dw !== w || dh !== h) { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); }
    c.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const fs = Math.max(14, Math.round(h / 30)), padY = Math.round(fs * 0.55);
    const line1 = `AWB ${awb}   |   ${account ? `${account}   |   ` : ''}${dmyhms(new Date())}`;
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
    step: 0, taken: {},
  };

  function supportedMimes() {
    if (!window.MediaRecorder) return [];
    return MIME_CHOICES.filter(m => MediaRecorder.isTypeSupported(m));
  }
  function stopFrameLoop() {
    const v = el.video;
    if (rec.raf) {
      if (rec.frameKind === 'video') v.cancelVideoFrameCallback?.(rec.raf);
      else cancelAnimationFrame(rec.raf);
    }
    rec.raf = 0;
  }
  function startFrameLoop(canvas, q, size) {
    const v = el.video;
    rec.lastFrameAt = performance.now();
    let lastMediaTime = -1, nextFrame = null;
    const interval = 1 / q.fps;
    rec.frameKind = typeof v.requestVideoFrameCallback === 'function' && typeof v.cancelVideoFrameCallback === 'function' ? 'video' : 'raf';
    const schedule = () => {
      rec.raf = rec.frameKind === 'video' ? v.requestVideoFrameCallback(frame) : requestAnimationFrame(frame);
    };
    function frame(now, metadata) {
      if (!rec.active || rec.finished || rec.recorder?.state === 'inactive') return;
      const mt = metadata?.mediaTime ?? v.currentTime;
      if (cameraLive() && mt !== lastMediaTime && (nextFrame === null || mt + 0.002 >= nextFrame)) {
        try {
          drawFrame(canvas, rec.awb, '', '', q.height, size);
          lastMediaTime = mt; rec.lastFrameAt = now;
          nextFrame = nextFrame === null ? mt + interval : Math.max(nextFrame + interval, mt + 0.001);
        } catch (_) {
          rec.interrupted = true;
          if (!rec.frameWarning) { rec.frameWarning = true; toast('Camera frame interrupted. Verify playback before submitting.', 'err'); }
        }
      }
      schedule();
    }
    schedule();
  }

  function updateButtons() {
    const awbOk = cleanCode(el.awb.value).length >= 6;
    const cameraBusy = cameraOpening || focusBusy;
    $('scanBtn').disabled = rec.active || !!rec.awaitingNext || cameraBusy;
    updateCameraStatus();
    el.recordBtn.disabled = rec.saving ? true : rec.active ? !!rec.finished || !!rec.capturing : !!rec.awaitingNext || cameraBusy || !(cameraLive() && awbOk);
    el.photoBtn.disabled = !!rec.saving || !rec.active || !cameraLive() || rec.capturing || rec.step>=STEPS.length;
    el.saveBtn.disabled = !rec.active || !!rec.saving || !!rec.capturing || takenCount()!==STEPS.length;
    el.awb.readOnly = rec.active || !!rec.awaitingNext;
    $('videoDownloadBtn').hidden = true;
    if(rec.active&&!rec.saving) setHint(rec.step<STEPS.length?'Step '+(rec.step+1)+': '+STEPS[rec.step].name+' — '+STEPS[rec.step].note: 'All three photos captured. Click Finish & Download ZIP when the unboxing video is complete.');
    if (!rec.active) {
      if(rec.awaitingNext){setHint('Download your files, then click Next return.');return;}
      if (!cameraLive()) setHint('Turn on the camera first.');
      else if (!awbOk) setHint('Scan or type the reverse AWB from the return packet.');
      else setHint('AWB ready. Click Start recording when you are ready.');
    }
  }
  el.awb.addEventListener('input', updateButtons);
  el.awb.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); updateButtons(); if (!rec.active && !el.recordBtn.disabled) setHint('AWB scanned. Click Start recording when ready.'); }
  });

  const takenCount = () => Object.keys(rec.taken).length;
  function renderSteps(){
    el.steps.replaceChildren();
    [...STEPS,{key:'video',name:'Unpacking Video'}].forEach((s,i)=>{
      const li=document.createElement('li');li.className='step'+(rec.step===i?' is-current':'');
      const b=document.createElement('button');b.type='button';b.className='photo-type';
      const done=i===3?rec.finished&&rec.chunks.length>0:!!rec.taken[s.key];
      b.disabled=!rec.active||rec.saving||rec.capturing||i===3||(!done&&i!==rec.step);
      b.setAttribute('aria-pressed',String(rec.step===i));b.textContent=(i+1)+'. '+s.name+(done?' ✓':'');
      b.onclick=()=>{rec.step=i;renderSteps();updateButtons();};
      li.append(b);el.steps.append(li);
    });
    const total=takenCount()+(rec.finished&&rec.chunks.length?1:0);
    el.progressText.textContent=total+' / 4';el.progressBar.style.width=total/4*100+'%';
    el.photoBtn.title=rec.step<3?STEPS[rec.step].name:'All photos captured';
  }

  async function startRecording() {
    if (!cameraLive() || cameraOpening || focusBusy) { toast('Wait for the camera to be ready', 'err'); return; }
    const awb = cleanCode(el.awb.value);
    if (rec.active || rec.starting || rec.awaitingNext) return;
    if ($('recoveryBanner').hidden === false) {toast('Download or discard the recovered draft first','err');return;}
    if (awb.length < 6) { toast('That AWB looks too short', 'err'); return; }
    const mimes = supportedMimes();
    if (!mimes.length) { toast('This browser can’t record video. Use Chrome.', 'err'); return; }
    if (rec.awaitingNext) { toast('Download your files and click Next return first', 'err'); return; }
    clearPhotos();
    rec.finished=false;
    rec.capturing=false;
    rec.awb = awb; el.awb.value = awb;
    rec.account = settings.current; rec.date = new Date();
    rec.step = 0; rec.taken = {}; rec.chunks = []; rec.interrupted = false;
    el.thumbs.innerHTML = '';

    const canvas = el.canvas;
    const q = { ...settings.quality };
    const sourceFps = Number(getCameraSettings(cameraTrack()).frameRate);
    q.fps = getRecordingFps(q, settings.antiFlicker, sourceFps);
    const size = recordingDimensions(el.video.videoWidth, el.video.videoHeight, q.height);
    rec.quality = { ...q }; rec.outputWidth = size.width; rec.outputHeight = size.height;
    rec.frameWarning = false;
    let out;
    try {
      drawFrame(canvas, rec.awb, '', '', q.height, size);
      out = canvas.captureStream();
    } catch (_) { toast('Recording couldn’t start', 'err'); sound.error(); return; }
    rec.recorder = null;
    // Some browser/encoder combinations reject a supported MIME at start; try the next real format.
    for (const mime of mimes) {
      try {
        const recorder = new MediaRecorder(out, { mimeType: mime, videoBitsPerSecond: Math.round(q.mbps * 1_000_000) });
        recorder.ondataavailable = e => { if (e.data?.size && recorder === rec.recorder) { rec.chunks.push(e.data); if(rec.chunks.length % 5 === 0) checkpoint(); } };
        recorder.onerror = () => { if (recorder === rec.recorder && rec.active) { rec.interrupted = true; toast('Recorder reported an error. Stop & save, then verify playback.', 'err'); } };
        recorder.start(1000);
        rec.recorder = recorder;
        rec.mime = recorder.mimeType || mime;
        rec.ext = rec.mime.startsWith('video/mp4') ? 'mp4' : 'webm';
        break;
      } catch (_) { /* try the next supported encoder */ }
    }
    if (!rec.recorder) { out.getTracks().forEach(t => t.stop()); toast('Recording could not start with the available encoders', 'err'); sound.error(); return; }
    rec.active = true; rec.startedAt = Date.now();
    startFrameLoop(canvas, q, size); checkpoint(); updateCameraStatus();
    rec.timer = setInterval(tick, 500); tick();

    try { sound.start(); } catch (_) {}
    el.camera.classList.add('is-recording');
    el.recBadge.hidden = false;
    el.stamp.hidden = false; el.stampAwb.textContent = rec.awb;
    el.stampMeta.textContent = `${pad(rec.date.getDate())}-${pad(rec.date.getMonth() + 1)}-${rec.date.getFullYear()}`;
    // restart the stamp animation
    el.stamp.style.animation = 'none'; void el.stamp.offsetWidth; el.stamp.style.animation = '';
    el.recordBtn.classList.add('is-recording'); el.recordBtnText.textContent = 'Stop recording';
    renderSteps(); updateButtons();
    setHint('Step 1: Barcode Image. Recording is running.');
    el.photoBtn.focus();
  }

  function tick() {
    const s = Math.floor((Date.now() - rec.startedAt) / 1000);
    el.recTime.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
    $('liveSize').textContent = 'REC · ' + fmtSize(rec.chunks.reduce((n,c)=>n+c.size,0));
    if (rec.active && !rec.finished && performance.now() - rec.lastFrameAt > 2000) {
      rec.interrupted = true;
      if (!rec.frameWarning) { rec.frameWarning = true; toast('Camera frames stalled. Keep this tab visible and verify the saved video.', 'err'); }
    }
  }

  function stopRecorder() {
    return new Promise((resolve) => {
      if (!rec.recorder || rec.recorder.state === 'inactive') { resolve(); return; }
      const recorder = rec.recorder;
      const timer = setTimeout(() => { rec.interrupted = true; resolve(); }, 10000);
      recorder.onstop = () => { clearTimeout(timer); resolve(); };
      try { recorder.stop(); } catch (err) { clearTimeout(timer); rec.interrupted = true; resolve(); }
    });
  }

  function resetRecordingUi() {
    rec.active = false;
    $('liveSize').textContent = 'Standby';
    rec.recorder?.stream?.getTracks().forEach(t=>t.stop());
    stopFrameLoop(); clearInterval(rec.timer);
    el.camera.classList.remove('is-recording');
    el.recBadge.hidden = true; el.stamp.hidden = true;
    el.recordBtn.classList.remove('is-recording'); el.recordBtnText.textContent = 'Start recording';
    renderSteps(); updateButtons();
  }

  async function cancelRecording() {
    if(rec.saving||rec.capturing)return;
    if (!window.confirm('Cancel this recording? The video and photos will not be saved.')) return;
    await stopRecorder(); await clearCheckpoint(); rec.chunks = [];
    clearPhotos();
    resetRecordingUi(); sound.stop(); toast('Recording cancelled');
  }

  async function stopVideo(){
    if(!rec.active||rec.finished||rec.saving||rec.capturing)return;
    rec.saving=true;updateButtons();el.recordBtnText.textContent='Stopping…';
    try{
      await stopRecorder();
      rec.finished=true;
      stopFrameLoop();clearInterval(rec.timer);
      rec.recorder?.stream?.getTracks().forEach(t=>t.stop());
      el.camera.classList.remove('is-recording');el.recBadge.hidden=true;
      el.recordBtn.classList.remove('is-recording');el.recordBtnText.textContent='Video stopped';
      $('liveSize').textContent='PHOTO MODE';
      try{sound.stop()}catch{}
      if(!rec.chunks.length){rec.interrupted=true;toast('No video captured. You can still take photos.','err');}
    }catch(err){toast(err.message,'err')}
    finally{rec.saving=false;checkpoint();updateButtons();renderSteps();el.photoBtn.focus();}
  }
  $('videoDownloadBtn').onclick=()=>{
    const blob=new Blob(rec.chunks,{type:rec.mime.split(';')[0]});
    if(blob.size)downloadBlob(blob,'Unpacking Video.'+rec.ext);
  };
  el.recordBtn.addEventListener('click', () => (rec.active ? stopVideo() : startRecording()));

  // ---------- photos ----------
  function clearPhotos() {
    Object.values(rec.taken).forEach((p) => URL.revokeObjectURL(p.url));
    rec.taken = {}; rec.step = 0; el.thumbs.innerHTML = '';
  }

  async function takePhoto() {
    if (!rec.active || rec.saving || rec.capturing || !cameraLive() || rec.step>=STEPS.length) return;
    rec.capturing=true; updateButtons();renderSteps();
    const category=STEPS[rec.step];
    try {
      const shot=document.createElement('canvas');
      drawFrame(shot,rec.awb,rec.account,'');
      const blob=await new Promise(r=>shot.toBlob(r,'image/jpeg',0.92));
      if(!blob) throw new Error('Photo capture failed');
      const old=rec.taken[category.key];if(old)URL.revokeObjectURL(old.url);
      rec.taken[category.key]={name:category.name+'.jpg',type:category.key,label:category.name,blob,url:URL.createObjectURL(blob)};
      const missing=STEPS.findIndex(s=>!rec.taken[s.key]);rec.step=missing<0?STEPS.length:missing;
      checkpoint();
      try{sound.shutter()}catch{}
      el.flash.classList.remove('go');void el.flash.offsetWidth;el.flash.classList.add('go');
      renderThumbs();renderSteps();
      setHint(rec.step<3?'Next: '+STEPS[rec.step].name:'Three photos captured. Finish the unboxing video and download ZIP.');
    }catch(err){toast(err.message,'err')}
    finally{rec.capturing=false;updateButtons();renderSteps()}
  }
  function renderThumbs(){
    el.thumbs.replaceChildren();
    Object.values(rec.taken).forEach((p,i)=>{
      const f=document.createElement('figure');f.className='thumb';
      const img=document.createElement('img');img.src=p.url;img.alt=p.label||'Photo '+(i+1);
      const cap=document.createElement('figcaption');cap.textContent=p.name;
      f.append(img,cap);el.thumbs.append(f);
    });
  }
  el.photoBtn.addEventListener('click', takePhoto);
  el.packetId.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.packetId.blur(); if (rec.active) el.photoBtn.focus(); } });
  el.subOrder.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.subOrder.blur(); } });

  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || !rec.active || el.kit.open) return;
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

  async function saveClaim(){
    if(!rec.active||rec.saving||rec.capturing||takenCount()!==STEPS.length)return;
    rec.saving=true;updateButtons();el.saveBtn.textContent='Saving…';setHint('Finishing video…');
    try{
      if(!rec.finished){await stopRecorder();rec.finished=true;stopFrameLoop();clearInterval(rec.timer);rec.recorder?.stream?.getTracks().forEach(t=>t.stop());el.recBadge.hidden=true;el.camera.classList.remove('is-recording');el.recordBtnText.textContent='Video stopped';}
      const video=new Blob(rec.chunks,{type:rec.mime.split(';')[0]});
      if(!video.size)throw new Error('No unpacking video captured. Your photos are retained in recovery; refresh only after recovery is available.');
      const files=[...STEPS.map(s=>({...rec.taken[s.key],use:s.name})),{name:'Unpacking Video.'+rec.ext,blob:video,use:'Unpacking Video'}];
      const zip=await zipFiles(files);
      const d={awb:rec.awb,account:rec.account};
      let where='Four evidence files in one ZIP. Nothing is uploaded.';
      if(rec.interrupted)where+=' Warning: video may be incomplete; verify playback.';
      let savedToFolder=false;
      if(rootDir&&folderState==='granted'){
        try{
          const dir=await ensureDir(await ensureDir(await ensureDir(rootDir,safeName(rec.account)),'Returns'),rec.awb+'_'+ymd(rec.date)+'_'+rec.date.getTime());
          await writeFile(dir,rec.awb+'.zip',zip);
          savedToFolder=true;where='Saved in '+rootDir.name+'. You can also download the ZIP.'+(rec.interrupted?' Warning: video may be incomplete; verify playback.':'');
        }catch(err){console.warn(err);where='Folder save failed. Download the ZIP below.'+(rec.interrupted?' Warning: video may be incomplete; verify playback.':'')}
      }
      rec.awaitingNext=true;
      rec.saving=false;el.saveBtn.textContent='Finish & Download ZIP';resetRecordingUi();
      openKit(d,'',files,where,zip);
      if(savedToFolder)void clearCheckpoint();
      else {recovered={awb:rec.awb,account:rec.account,at:rec.date.toISOString(),mime:rec.mime,ext:rec.ext,chunks:rec.chunks.slice(),photos:Object.values(rec.taken).map(({name,blob})=>({name,blob}))};const finalDraft=recovered;draftWrite=draftWrite.then(()=>idb.set('recovery-v3',finalDraft)).catch(()=>{});}
      try{sound.done()}catch{}
    }catch(err){console.error(err);rec.saving=false;checkpoint();el.saveBtn.textContent='Retry save';updateButtons();renderSteps();setHint('Save failed. Retry without refreshing.');toast(err.message,'err')}
  }
  el.saveBtn.addEventListener('click', saveClaim);

  // ---------- claim kit ----------
  // ZIP with stored entries and CRC32, preserving original media.
  async function zipFiles(files){
    const enc=new TextEncoder(),parts=[],central=[];let offset=0;
    const table=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
    for(const f of files){
      const name=enc.encode(f.name),data=new Uint8Array(await f.blob.arrayBuffer());
      let crc=0xffffffff;for(const b of data)crc=table[(crc^b)&255]^(crc>>>8);crc=(crc^0xffffffff)>>>0;
      const h=new Uint8Array(30+name.length),v=new DataView(h.buffer);
      v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);h.set(name,30);
      const c=new Uint8Array(46+name.length),w=new DataView(c.buffer);
      w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);c.set(name,46);
      parts.push(h,data);central.push(c);offset+=h.length+data.length;
    }
    const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,central.reduce((n,c)=>n+c.length,0),true);e.setUint32(16,offset,true);
    return new Blob([...parts,...central,end],{type:'application/zip'});
  }
  function openKit(d,description,files,where,zip){
    el.kitSub.textContent='AWB '+d.awb;el.kitPath.textContent=where;el.kitFiles.replaceChildren();
    for(const f of files){
      const li=document.createElement('li');const n=document.createElement('span');n.className='kit-file-name';n.textContent=f.name;
      const z=document.createElement('span');z.className='kit-file-size';z.textContent=fmtSize(f.blob.size);
      li.append(n,z);el.kitFiles.append(li);
    }
    const b=$('kitZip');b.textContent='Download ZIP';b.disabled=false;
    b.onclick=async()=>{b.disabled=true;try{downloadBlob(zip||await zipFiles(files),d.awb+'.zip');b.textContent='Download ZIP again'}catch(err){toast('ZIP download failed: '+err.message,'err')}finally{b.disabled=false}};
    el.kit.showModal();
    if(zip){downloadBlob(zip,d.awb+'.zip');b.textContent='Download ZIP again'}
  }
  async function nextReturn(){
    if(!confirm('Have you saved or downloaded all the files you need?'))return;
    await clearCheckpoint();recovered=null;$('recoveryBanner').hidden=true;rec.awaitingNext=false;rec.finished=false;
    el.kit.close();clearPhotos();rec.chunks=[];el.awb.value='';renderSteps();updateButtons();el.awb.focus();
  }
  el.kitClose.addEventListener('click',()=>el.kit.close());
  el.kitNext.addEventListener('click',nextReturn);
  $('showFilesBtn')?.addEventListener('click',()=>{if(rec.awaitingNext&&!el.kit.open)el.kit.showModal()});
  el.kit.addEventListener('close',()=>{const b=$('showFilesBtn');if(b)b.hidden=!rec.awaitingNext});
  el.kit.addEventListener('cancel',()=>{const b=$('showFilesBtn');if(b)b.hidden=!rec.awaitingNext});

  // ---------- claims list (cloud records + this computer's folder) ----------
  let claimFilter = 'pending';
  el.pendingFilter.forEach((b) => b.addEventListener('click', () => {
    claimFilter = b.dataset.filter;
    el.pendingFilter.forEach((x) => x.classList.toggle('is-active', x === b));
    renderPending();
  }));

  const claimId = (account, awb, day) => `${safeName(account)}_${awb}_${day}`.replace(/[\/\s]+/g, '-');
  const today0 = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
  function daysLeftFor(day) {
    const [y, m, dd] = day.split('-').map(Number);
    const due = new Date(y, m - 1, dd); due.setDate(due.getDate() + settings.deadline);
    return Math.round((due - today0()) / 86400000);
  }

  async function scanFolder() {
    if (!rootDir || folderState !== 'granted') return null;
    const items = [];
    for await (const [accName, accHandle] of rootDir.entries()) {
      if (accHandle.kind !== 'directory') continue;
      let returns;
      try { returns = await accHandle.getDirectoryHandle('Returns'); } catch (_) { continue; }
      for await (const [name, h] of returns.entries()) {
        if (h.kind !== 'directory') continue;
        const m = name.match(/^(.+)_(\d{4}-\d{2}-\d{2})$/);
        if (!m) continue;
        let count = 0; for await (const _ of h.keys()) count += 1; // eslint-disable-line no-unused-vars
        items.push({ id: claimId(accName, m[1], m[2]), awb: m[1], account: accName, recordedYmd: m[2], count, status: 'pending', local: true });
      }
    }
    return items;
  }

  async function collectClaims() {
    const folder = (await scanFolder().catch(() => null)) || [];
    const local = readLocalClaims();
    const byId = new Map(local.map(c => [c.id,c]));
    if (cloud.user) cloud.claims.forEach(c => byId.set(c.id,{...byId.get(c.id),...c,cloud:true}));
    folder.forEach((f) => {
      const c = byId.get(f.id);
      if (c) { c.local = true; c.count = f.count; } else byId.set(f.id, f);
    });
    return { list: [...byId.values()], source: cloud.user ? 'cloud' : (folderState === 'granted' || local.length ? 'folder' : 'none') };
  }

  function updateCounts(list) {
    $('statToday').textContent = list.filter(c => c.recordedYmd === ymd(new Date())).length;
    $('statDue').textContent = list.filter(c => c.status !== 'filed' && daysLeftFor(c.recordedYmd) <= 3).length;
    const pending = list.filter((c) => c.status !== 'filed').length;
    const filed = list.filter((c) => c.status === 'filed').length;
    $('statPending').textContent=pending; $('statFiled').textContent=filed;
    el.countPending.textContent = pending || '';
    el.countFiled.textContent = filed || '';
    el.pendingCount.hidden = !pending; el.pendingCount.textContent = pending;
  }

  async function renderPending() {
    const { list, source } = await collectClaims();
    updateCounts(list);
    el.pendingSub.textContent = source === 'cloud'
      ? 'Your claim records from the cloud, plus return folders on this computer. Mark a claim as filed once you raise the Meesho ticket.'
      : 'Return folders in your save folder. Sign in from Settings to keep claim records in the cloud and see them in any browser.';
    el.pendingList.innerHTML = '';

    if (source === 'none') {
      const e = document.createElement('div'); e.className = 'empty';
      if (folderState === 'unsupported') {
        e.innerHTML = '<strong>Sign in to see your claims</strong>This browser can’t read folders, but signed-in claim records show up here.';
      } else {
        e.innerHTML = '<strong>Nothing to show yet</strong>Choose a save folder or sign in with Google to list your claims here.';
        const b = document.createElement('button'); b.className = 'btn btn-small btn-dark'; b.type = 'button';
        b.textContent = folderState === 'prompt' ? 'Allow folder access' : 'Choose folder';
        b.addEventListener('click', async () => { await (folderState === 'prompt' ? askPermission() : pickFolder()); renderPending(); });
        e.appendChild(b);
      }
      el.pendingList.appendChild(e); return;
    }

    const shown = list
      .filter(c => [c.awb,c.subOrder,c.account,c.issue].join(' ').toLowerCase().includes($('claimSearch').value.trim().toLowerCase()))
      .filter((c) => (claimFilter === 'filed' ? c.status === 'filed' : c.status !== 'filed'))
      .map((c) => ({ ...c, left: daysLeftFor(c.recordedYmd) }))
      .sort((a, b) => (claimFilter === 'filed' ? String(b.filedAt || '').localeCompare(String(a.filedAt || '')) : a.left - b.left));

    if (!shown.length) {
      el.pendingList.innerHTML = claimFilter === 'filed'
        ? '<div class="empty"><strong>No filed claims yet</strong>Claims you mark as filed show up here.</div>'
        : '<div class="empty"><strong>No pending claims</strong>Record a return and it will show up here.</div>';
      return;
    }

    shown.forEach((it) => {
      const row = document.createElement('div');
      const filed = it.status === 'filed';
      row.className = 'pending-row ' + (filed ? 'is-filed' : it.left < 0 ? 'is-late' : it.left <= 1 ? 'is-urgent' : it.left <= 3 ? 'is-soon' : 'is-ok');
      const days = document.createElement('div'); days.className = 'days';
      if (filed) {
        const fd = it.filedAt ? new Date(it.filedAt) : null;
        days.innerHTML = `<span class="days-small">${fd ? `${pad(fd.getDate())}-${pad(fd.getMonth() + 1)}` : '✓'}</span><small>filed</small>`;
      } else {
        days.innerHTML = it.left < 0 ? `${-it.left}<small>days late</small>` : it.left === 0 ? 'Today<small>last day</small>' : `${it.left}<small>${it.left === 1 ? 'day left' : 'days left'}</small>`;
      }
      const info = document.createElement('div');
      const a = document.createElement('div'); a.className = 'pending-awb'; a.textContent = it.awb;
      if (it.cloud) { const t = document.createElement('span'); t.className = 'tag tag-cloud'; t.textContent = 'Cloud'; a.appendChild(t); }
      if (it.local) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'This computer'; a.appendChild(t); }
      const meta = document.createElement('div'); meta.className = 'pending-meta';
      const [y, m, dd] = it.recordedYmd.split('-');
      const parts = [it.account, `returned ${dd}-${m}-${y}`];
      if (it.subOrder) parts.push(`Sub order ${it.subOrder}`);
      if (it.incomplete) parts.push('Incomplete evidence');
      if (it.issue) parts.push(it.issue.replace(/^I have received /, '').replace(/^Item\/s are /, 'Items '));
      if(it.ticketId) parts.push('Ticket '+it.ticketId);
      if(it.outcome) parts.push(it.outcome);
      if(Number(it.claimAmount)>0) parts.push('₹'+Number(it.claimAmount).toFixed(2)+' claimed');
      if(Number(it.paidAmount)>0) parts.push('₹'+Number(it.paidAmount).toFixed(2)+' received');
      if (it.local && it.count) parts.push(`${it.count} files`);
      meta.textContent = parts.join(' · ');
      info.append(a, meta);

      const actions = document.createElement('div'); actions.className = 'pending-actions';
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn btn-small btn-outline'; copy.textContent = 'Copy AWB';
      copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(it.awb); toast('AWB copied', 'ok'); } catch (_) { /* ignore */ } });
      actions.appendChild(copy);
      const details=document.createElement('button');details.type='button';details.className='btn btn-small btn-outline';details.textContent='Details';
      details.onclick=()=>editClaim(it);actions.appendChild(details);
      {
        const mark = document.createElement('button'); mark.type = 'button';
        mark.className = filed ? 'btn btn-small btn-outline' : 'btn btn-small btn-dark';
        mark.textContent = filed ? 'Move to pending' : 'Mark filed';
        mark.addEventListener('click', () => { if(it.cloud) setClaimStatus(it.id, filed ? 'pending' : 'filed'); else { saveLocalClaim({...it,status:filed?'pending':'filed',filedAt:filed?null:new Date().toISOString()}); renderPending(); } });
        actions.appendChild(mark);
      }
      row.append(days, info, actions); el.pendingList.appendChild(row);
    });
  }
  async function refreshPendingCount() { try { const { list } = await collectClaims(); updateCounts(list); } catch (_) { /* ignore */ } }
  el.refreshPending.addEventListener('click', renderPending);

  // ---------- cloud sync (Firebase: Google sign-in + Firestore) ----------
  const FB_VERSION = '13.4.0';
  const cloud = { ready: false, user: null, auth: null, db: null, A: null, F: null, unsubUser: null, unsubClaims: null, claims: [], pushTimer: 0, error: false };
  const syncable = () => ({
    accounts: settings.accounts, current: settings.current, sound: settings.sound,
    deadline: settings.deadline, template: settings.template, quality: settings.quality,
  });

  function renderCloud() {
    const cfgOk = cloud.ready;
    const u = cloud.user;
    el.signInBtn.hidden = !cfgOk || !!u;
    el.userChip.hidden = !u;
    el.userChip.classList.toggle('is-error', cloud.error);
    if (u) {
      el.userPhoto.src = u.photoURL || '';
      el.userInitial.textContent = ((u.displayName || u.email || '?').trim()[0] || '?').toUpperCase();
      el.userChip.title = `Cloud sync on · ${u.email || ''}`;
    }
    el.cloudSignInBtn.hidden = !cfgOk || !!u;
    el.cloudSignOutBtn.hidden = !u;
    el.cloudStatus.className = 'cloud-status' + (u ? (cloud.error ? ' is-err' : ' is-on') : '');
    el.cloudStatus.textContent = !cfgOk ? (cloud.failed ? 'Unavailable' : 'Not set up') : u ? (cloud.error ? 'Sync error' : 'On') : 'Off';
    el.cloudText.textContent = u
      ? `Signed in as ${u.email}. Your settings and claim records sync to the cloud (Mumbai) and show up in any browser where you sign in. Videos and photos stay on this computer.`
      : cloud.failed
        ? 'Cloud sync couldn’t load. Check your internet connection and refresh the page.'
        : 'Sign in with Google to keep your settings and claim records in the cloud, so they show up in any browser, anywhere. Videos and photos always stay on this computer.';
  }

  async function initCloud() {
    const cfg = window.SABOOT_FIREBASE;
    if (!cfg || !cfg.apiKey || /^PASTE/.test(cfg.apiKey)) { renderCloud(); return; }
    try {
      const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
      const [appM, A, F] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
      const app = appM.initializeApp(cfg);
      cloud.A = A; cloud.F = F;
      cloud.auth = A.getAuth(app);
      try {
        cloud.db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
      } catch (_) { cloud.db = F.getFirestore(app); }
      cloud.ready = true;
      A.onAuthStateChanged(cloud.auth, onCloudUser);
    } catch (err) {
      console.error('Cloud sync failed to load', err);
      cloud.failed = true;
    }
    renderCloud();
  }

  async function cloudSignIn() {
    if (!cloud.ready) return;
    const p = new cloud.A.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { await cloud.A.signInWithPopup(cloud.auth, p); }
    catch (err) {
      if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(err.code)) {
        toast(err.code === 'auth/popup-blocked' ? 'Allow pop-ups for Saboot, then try again' : `Sign-in didn’t work (${err.code || 'error'})`, 'err');
      }
    }
  }
  async function cloudSignOut() {
    if (!cloud.ready) return;
    if (rec.active) { toast('Finish the recording first', 'err'); return; }
    await cloud.A.signOut(cloud.auth);
    toast('Signed out. Settings stay on this browser.');
  }
  el.signInBtn.addEventListener('click', cloudSignIn);
  el.cloudSignInBtn.addEventListener('click', cloudSignIn);
  el.cloudSignOutBtn.addEventListener('click', cloudSignOut);
  el.userChip.addEventListener('click', () => { showView('settings'); el.cloudCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); });

  function onCloudUser(u) {
    if (cloud.unsubUser) { cloud.unsubUser(); cloud.unsubUser = null; }
    if (cloud.unsubClaims) { cloud.unsubClaims(); cloud.unsubClaims = null; }
    cloud.user = u; cloud.claims = []; cloud.error = false;
    renderCloud();
    if (!u) { refreshPendingCount(); if (currentView === 'pending') renderPending(); return; }
    const { doc, collection, onSnapshot } = cloud.F;
    let first = true;
    cloud.unsubUser = onSnapshot(doc(cloud.db, 'users', u.uid), (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      const data = snap.data();
      if (first) {
        first = false;
        if (!data || !data.settings) { pushSettingsNow(); toast('Cloud sync is on. Your settings are saved to the cloud.', 'ok'); return; }
        toast('Cloud sync is on', 'ok');
      }
      if (data && data.settings) applyRemoteSettings(data.settings);
    }, (err) => { console.error(err); cloud.error = true; renderCloud(); toast(`Cloud sync error (${err.code})`, 'err'); });
    cloud.unsubClaims = onSnapshot(collection(cloud.db, 'users', u.uid, 'claims'), (qs) => {
      cloud.claims = qs.docs.map((x) => ({ id: x.id, ...x.data() }));
      refreshPendingCount();
      if (currentView === 'pending') renderPending();
    }, (err) => { console.error(err); cloud.error = true; renderCloud(); });
  }

  function applyRemoteSettings(r) {
    if (!r || typeof r !== 'object') return;
    if (Array.isArray(r.accounts) && r.accounts.length) settings.accounts = r.accounts.map(safeName);
    if (!rec.active && r.current && settings.accounts.includes(r.current)) settings.current = r.current;
    if (!settings.accounts.includes(settings.current)) settings.current = settings.accounts[0];
    if (typeof r.sound === 'boolean') settings.sound = r.sound;
    if (Number(r.deadline) > 0) settings.deadline = Math.min(60, Math.max(1, Number(r.deadline)));
    if (typeof r.template === 'string' && r.template.trim()) settings.template = r.template;
    if (r.quality && !rec.active) settings.quality = normQuality(r.quality);
    saveSettings(true);
    renderAccounts(); renderQuality();
    el.soundToggle.checked = settings.sound;
    el.deadline.value = settings.deadline;
    if (document.activeElement !== el.template) el.template.value = settings.template;
    if (currentView === 'pending') renderPending();
  }

  function queueCloudPush() {
    if (!cloud.user) return;
    clearTimeout(cloud.pushTimer);
    cloud.pushTimer = setTimeout(pushSettingsNow, 700);
  }
  async function pushSettingsNow() {
    if (!cloud.user) return;
    const { doc, setDoc, serverTimestamp } = cloud.F;
    try {
      await setDoc(doc(cloud.db, 'users', cloud.user.uid), { settings: syncable(), email: cloud.user.email || '', updatedAt: serverTimestamp() }, { merge: true });
      if (cloud.error) { cloud.error = false; renderCloud(); }
    } catch (err) { console.error(err); cloud.error = true; renderCloud(); }
  }

  async function saveClaimToCloud(record) {
    if (!cloud.user) return;
    const { doc, setDoc, serverTimestamp } = cloud.F;
    const id = claimId(record.account, record.awb, record.recordedYmd);
    try {
      await setDoc(doc(cloud.db, 'users', cloud.user.uid, 'claims', id), { ...record, status: 'pending', updatedAt: serverTimestamp() }, { merge: true });
    } catch (err) { console.error(err); toast('Saved on this computer, but the cloud record failed', 'err'); }
  }
  async function setClaimStatus(id, status) {
    if (!cloud.user) return;
    const { doc, updateDoc, serverTimestamp } = cloud.F;
    try {
      await updateDoc(doc(cloud.db, 'users', cloud.user.uid, 'claims', id), { status, filedAt: status === 'filed' ? new Date().toISOString() : null, updatedAt: serverTimestamp() });
      toast(status === 'filed' ? 'Marked as filed' : 'Moved back to pending', 'ok');
    } catch (err) { console.error(err); toast('Couldn’t update the claim', 'err'); }
  }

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

  // ---------- video quality ----------
  const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const mbPerMin = (q) => Math.max(1, Math.round((q.mbps * 60) / 8 + 0.2));
  function matchPreset(q) {
    return Object.keys(PRESETS).find((k) => PRESETS[k].height === q.height && PRESETS[k].mbps === q.mbps && PRESETS[k].fps === q.fps) || 'custom';
  }
  function renderQuality() {
    const q = settings.quality;
    el.presets.forEach((b) => { const on = b.dataset.preset === q.preset; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', on); });
    el.resSelect.value = String(q.height);
    el.bitrateInput.value = String(q.mbps);
    el.bitrateValue.textContent = `${q.mbps.toFixed(1)} Mbps`;
    el.fpsSelect.value = String(q.fps);
    const mb = mbPerMin(q);
    el.qualityEstimate.textContent = `About ${mb} MB per minute`;
    $('hudQuality').textContent=q.height+'P / ≤'+q.fps+' FPS';
    updateCameraStatus();
    el.qualityChip.textContent = `${q.height}p · about ${mb} MB/min`;
  }
  function setQuality(next) {
    if (rec.active) { toast('You can’t change quality while recording', 'err'); renderQuality(); return; }
    settings.quality = normQuality(next); saveSettings(); renderQuality();
  }
  el.presets.forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.preset;
    setQuality(k === 'custom' ? { ...settings.quality, preset: 'custom' } : { preset: k, ...PRESETS[k] });
  }));
  const fromControls = () => {
    const q = { height: Number(el.resSelect.value), mbps: Math.round(Number(el.bitrateInput.value) * 10) / 10, fps: Number(el.fpsSelect.value) };
    q.preset = matchPreset(q); return q;
  };
  el.resSelect.addEventListener('change', () => setQuality(fromControls()));
  el.fpsSelect.addEventListener('change', () => setQuality(fromControls()));
  el.bitrateInput.addEventListener('input', () => {
    const v = Number(el.bitrateInput.value);
    el.bitrateValue.textContent = `${v.toFixed(1)} Mbps`;
    el.qualityEstimate.textContent = `About ${mbPerMin({ mbps: v })} MB per minute`;
  });
  el.bitrateInput.addEventListener('change', () => setQuality(fromControls()));
  el.qualityChip.addEventListener('click', () => { showView('settings'); el.qualityCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); });

  // click sound on every button press (photo/record have their own sounds)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b === el.photoBtn || b === el.recordBtn || b === el.saveBtn) return;
    sound.click();
  }, true);

  window.addEventListener('beforeunload', (e) => { if (rec.active) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && rec.active && !rec.finished) rec.interrupted = true;
    else if (rec.active && !rec.finished && rec.interrupted) toast('Recording may have been interrupted in the background. Verify playback.', 'err');
  });

  function editClaim(it){
    const dlg=$('claimDetailsDialog'), form=$('claimDetailsForm');
    const keys=['ticketId','outcome','claimAmount','paidAmount','rejectionReason'];
    keys.forEach(k=>form.elements[k].value=it[k]??'');
    $('claimDetailsTitle').textContent='Claim · '+it.awb;
    form.onsubmit=async e=>{
      e.preventDefault();
      const fields=Object.fromEntries(keys.map(k=>[k,form.elements[k].value.trim()]));
      fields.claimAmount=Number(fields.claimAmount)||0;fields.paidAmount=Number(fields.paidAmount)||0;
      saveLocalClaim({...it,...fields});
      if(it.cloud&&cloud.user){try{const {doc,updateDoc,serverTimestamp}=cloud.F;await updateDoc(doc(cloud.db,'users',cloud.user.uid,'claims',it.id),{...fields,updatedAt:serverTimestamp()})}catch{toast('Saved locally; cloud update failed','err')}}
      dlg.close();renderPending();
    };
    dlg.showModal();
  }
  $('claimDetailsClose').onclick=()=>$('claimDetailsDialog').close();
  // Local claim metadata remains available without sign-in. Media never enters this store.
  const localKey = () => 'saboot.claims.v2.' + (cloud.user?.uid || 'device');
  function readLocalClaims(){try{return JSON.parse(localStorage.getItem(localKey())||'[]')}catch{return []}}
  function saveLocalClaim(record){
    const id=record.id||claimId(record.account,record.awb,record.recordedYmd);
    const rows=readLocalClaims(); const i=rows.findIndex(c=>c.id===id);
    const item={status:'pending',...(i>=0?rows[i]:{}),...record,id};
    if(i>=0) rows[i]=item; else rows.push(item);
    try{localStorage.setItem(localKey(),JSON.stringify(rows))}catch{toast('Local claim index is full; evidence files are unaffected','err')}
  }
  $('claimSearch').addEventListener('input',renderPending);
  $('claimExport').addEventListener('click',async()=>{
    const {list}=await collectClaims();
    const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
    const keys=['awb','account','subOrder','packetId','issue','recordedYmd','status','filedAt','ticketId','outcome','claimAmount','paidAmount','rejectionReason'];
    downloadBlob(new Blob(['\ufeff'+[keys.join(','),...list.map(c=>keys.map(k=>cell(c[k])).join(','))].join('\r\n')],{type:'text/csv;charset=utf-8'}),'saboot-claims.csv');
  });
  $('scanBtn').addEventListener('click',async()=>{
    if(!cameraLive()){toast('Turn on the camera first','err');return}
    if(!('BarcodeDetector' in window)){toast('Camera barcode scanning unsupported. Use a USB scanner or type the AWB.','err');el.awb.focus();return}
    const btn=$('scanBtn');btn.disabled=true;btn.textContent='Scanning…';
    try{
      const formats=await BarcodeDetector.getSupportedFormats();
      const detector=new BarcodeDetector({formats:formats.filter(f=>['code_128','code_39','ean_13','ean_8','itf','qr_code','data_matrix'].includes(f))});
      const end=Date.now()+12000;
      while(Date.now()<end && cameraLive()&&!rec.active){
        const found=await detector.detect(el.video);
        const value=found.map(x=>x.rawValue.trim()).find(v=>/^[A-Za-z0-9-]{6,40}$/.test(v));
        if(value){el.awb.value=value;updateButtons();setHint('AWB scanned. Click Start recording when ready.');return}
        await new Promise(r=>setTimeout(r,300));
      }
      toast('Barcode not found. Type or scan using a USB scanner.','err');
    }catch{toast('Barcode scanning unavailable. Enter AWB manually.','err')}
    finally{btn.textContent='Scan barcode';btn.disabled=rec.active||!!rec.awaitingNext}
  });
  // V3: workstation controls, on-device OCR when available, and local recovery.
  const theme=$('themeSelect');
  function applyTheme(v){document.body.dataset.theme=v;theme.value=v;try{localStorage.setItem('saboot.theme',v)}catch{}}
  try{applyTheme(localStorage.getItem('saboot.theme')==='light'?'light':'dark')}catch{applyTheme('dark')}
  theme.onchange=()=>applyTheme(theme.value);
  function focusMode(on){document.body.classList.toggle('focus-mode',on);$('focusBtn').textContent=on?'Exit focus':'Focus mode';$('focusBtn').setAttribute('aria-pressed',String(on))}
  $('focusBtn').onclick=()=>focusMode(!document.body.classList.contains('focus-mode'));
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape')focusMode(false);
    if(e.repeat||currentView!=='record'||el.kit.open||$('claimDetailsDialog').open||$('ocrDialog').open)return;
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&rec.active){e.preventDefault();takenCount()===STEPS.length?saveClaim():stopVideo();return}
    if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)||e.target?.isContentEditable)return;
    if(e.key.toLowerCase()==='r'&&!e.ctrlKey&&!e.metaKey&&!rec.active&&!el.recordBtn.disabled){e.preventDefault();startRecording()}
  });
  function estimateClarity(canvas){
    const c=document.createElement('canvas');c.width=240;c.height=135;const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(canvas,0,0,c.width,c.height);const a=ctx.getImageData(5,5,230,115).data,w=230,h=115;
    const g=new Float32Array(w*h);for(let i=0;i<g.length;i++)g[i]=.299*a[i*4]+.587*a[i*4+1]+.114*a[i*4+2];
    let sum=0,sq=0,n=0;for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,v=4*g[i]-g[i-1]-g[i+1]-g[i-w]-g[i+w];sum+=v;sq+=v*v;n++}
    return sq/n-(sum/n)**2;
  }
  $('ocrBtn').onclick=async()=>{
    if(!cameraLive()){toast('Turn on the camera first','err');return}
    if(!('TextDetector' in window)){toast('Text OCR is not supported by this browser. Use barcode scan or enter label details manually.','err');return}
    const b=$('ocrBtn');b.disabled=true;
    try{const detector=new TextDetector();const lines=await detector.detect(el.video);
      const text=lines.map(x=>x.rawValue).join('\n');if(!text){toast('No text detected. Move the label closer.','err');return}
      $('ocrText').value=text;$('ocrDialog').showModal();
    }catch{toast('Label reading unavailable. Enter details manually.','err')}finally{b.disabled=false}
  };
  $('ocrClose').onclick=()=>$('ocrDialog').close();
  $('ocrApply').onclick=()=>{if(rec.active){toast('AWB cannot change during recording','err');return}const v=cleanCode($('ocrAwb').value);if(v.length<6){toast('Verify and enter a valid AWB','err');return}el.awb.value=v;updateButtons();$('ocrDialog').close()};
  let draftWrite=Promise.resolve(),recovered=null,draftWarned=false;
  function checkpoint(){
    if(!rec.active||rec.saving)return;
    const draft={awb:rec.awb,account:rec.account,at:rec.date.toISOString(),mime:rec.mime,ext:rec.ext,chunks:rec.chunks.slice(),photos:Object.values(rec.taken).map(({name,blob})=>({name,blob}))};
    draftWrite=draftWrite.then(()=>idb.set('recovery-v3',draft)).catch(()=>{if(!draftWarned){draftWarned=true;toast('Recovery storage unavailable; save the recording normally','err')}});
  }
  async function clearCheckpoint(){await draftWrite;try{await idb.set('recovery-v3',null)}catch{}}
  async function checkRecovery(){try{recovered=await idb.get('recovery-v3');if(recovered?.chunks?.length||recovered?.photos?.length)$('recoveryBanner').hidden=false}catch{}}
  $('recoverBtn').onclick=()=>{if(!recovered)return;const files=[...(recovered.photos||[]).map(p=>({...p,use:'Photo'}))];if(recovered.chunks.length)files.unshift({name:'Unpacking Video.'+recovered.ext,blob:new Blob(recovered.chunks,{type:recovered.mime.split(';')[0]}),use:'Video'});rec.awaitingNext=true;openKit({awb:recovered.awb},'',files,'Recovered evidence. Download ZIP and verify video playback.');};
  $('discardRecovery').onclick=async()=>{if(!confirm('Discard recovered draft? Make sure you downloaded any needed files.'))return;await clearCheckpoint();recovered=null;$('recoveryBanner').hidden=true};
  async function renderAnalytics(){
    const {list}=await collectClaims();const account=$('analyticsAccount'),previous=account.value;
    account.replaceChildren(new Option('All accounts',''),...[...new Set([...settings.accounts,...list.map(c=>c.account)])].map(a=>new Option(a,a)));account.value=previous;
    const month=$('analyticsMonth').value;const rows=list.filter(c=>(!account.value||c.account===account.value)&&(!month||c.recordedYmd?.startsWith(month)));
    const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n);
    $('aReturns').textContent=rows.length;$('aFiled').textContent=rows.filter(c=>c.status==='filed').length;
    $('aClaimed').textContent=money(rows.reduce((n,c)=>n+(Number(c.claimAmount)||0),0));$('aPaid').textContent=money(rows.reduce((n,c)=>n+(Number(c.paidAmount)||0),0));
    const bars=$('analyticsBars');bars.replaceChildren();for(const outcome of ['Not decided','Under review','Approved','Rejected','Paid']){const num=rows.filter(c=>(c.outcome||'Not decided')===outcome).length;const row=document.createElement('div');row.className='analytics-bar';const label=document.createElement('span');label.textContent=outcome;const track=document.createElement('div');track.className='analytics-track';const fill=document.createElement('span');fill.style.width=(rows.length?num/rows.length*100:0)+'%';track.append(fill);const amount=document.createElement('strong');amount.textContent=num;row.append(label,track,amount);bars.append(row)}
  }
  $('analyticsAccount').onchange=renderAnalytics;$('analyticsMonth').onchange=renderAnalytics;$('analyticsRefresh').onclick=renderAnalytics;
  checkRecovery();
  // ---------- boot ----------
  renderAccounts(); renderSteps(); updateButtons(); renderQuality();
  initFolder().then(refreshPendingCount);
  initCloud();
  // start the camera on load only if permission was already given, so no surprise prompt
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'camera' }).then((p) => { if (p.state === 'granted') startCamera(settings.cameraId); }).catch(() => {});
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
