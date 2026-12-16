(() => {
  'use strict';

  const DB_NAME = 'catatan_ternak_smart_farm_idb';
  const DB_VERSION = 1;
  const HPL_DAYS = 283;
  const PKB_DAYS = 60;
  const BIRAHI_DAYS = 21;

  const STATUS_REPRODUKSI = [
    'Siap IB',
    'Menunggu PKB',
    'Bunting',
    'Laktasi',
    'Kering Kandang'
  ];
  const HASIL_PKB = ['Belum Diperiksa', 'Bunting', 'Tidak Bunting'];
  const BULAN_SINGKAT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const BULAN_LENGKAP = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- Date & Format Helpers (Pure civil ISO YYYY-MM-DD math) ---
  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isoToEpochDay(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return isoToEpochDay(todayIso());
    const [y, m, d] = iso.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  }

  function epochDayToIso(epochDay) {
    const dt = new Date(epochDay * 86400000);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addDaysIso(iso, days) {
    return epochDayToIso(isoToEpochDay(iso) + days);
  }

  function diffDaysIso(targetIso, baseIso = todayIso()) {
    return isoToEpochDay(targetIso) - isoToEpochDay(baseIso);
  }

  function formatIndoDate(iso) {
    if (!iso) return '-';
    const [y, m, d] = iso.split('-').map(Number);
    return `${String(d).padStart(2, '0')} ${BULAN_SINGKAT[m - 1] || ''} ${y}`;
  }

  function formatIndoDateFull(iso) {
    if (!iso) return '-';
    const [y, m, d] = iso.split('-').map(Number);
    return `${d} ${BULAN_LENGKAP[m - 1] || ''} ${y}`;
  }

  function formatShortDayMonth(iso) {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  }

  function formatRelativeDays(targetIso, baseIso = todayIso()) {
    const diff = diffDaysIso(targetIso, baseIso);
    if (diff === 0) return 'Hari ini';
    if (diff === 1) return 'Besok';
    if (diff === -1) return 'Kemarin';
    if (diff > 1) return `${diff} hari lagi`;
    return `Lewat ${Math.abs(diff)} hari`;
  }

  function formatDateTimeLocal(dtStr) {
    if (!dtStr) return '-';
    const dt = new Date(dtStr);
    if (Number.isNaN(dt.getTime())) return dtStr;
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    return `${formatIndoDate(iso)}, ${hh}:${mm}`;
  }

  function formatRupiah(amount) {
    const num = Number(amount) || 0;
    const absStr = Math.abs(Math.round(num)).toLocaleString('id-ID');
    return num < 0 ? `-Rp ${absStr}` : `Rp ${absStr}`;
  }

  function formatNumber(val) {
    const num = Number(val) || 0;
    return num.toLocaleString('id-ID', { maximumFractionDigits: 2 });
  }

  function currentMonthPrefix() {
    return todayIso().slice(0, 7);
  }

  function currentMonthName() {
    const d = new Date();
    return `${BULAN_LENGKAP[d.getMonth()]} ${d.getFullYear()}`;
  }

  // --- IndexedDB Layer ---
  const FarmDB = {
    db: null,

    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('sapi')) {
            db.createObjectStore('sapi', { keyPath: 'nomor' });
          }
          if (!db.objectStoreNames.contains('catatan_ib')) {
            db.createObjectStore('catatan_ib', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('kategori_barang')) {
            db.createObjectStore('kategori_barang', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('stok_barang')) {
            db.createObjectStore('stok_barang', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('catatan_bebas')) {
            db.createObjectStore('catatan_bebas', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('produksi_susu')) {
            db.createObjectStore('produksi_susu', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('transaksi_keuangan')) {
            db.createObjectStore('transaksi_keuangan', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }
        };
        req.onsuccess = (e) => {
          this.db = e.target.result;
          resolve(this.db);
        };
        req.onerror = () => reject(req.error);
      });
    },

    async getAll(storeName) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },

    async put(storeName, value) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).put(value);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },

    async delete(storeName, key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    },

    async ensureSeeded() {
      const sapi = await this.getAll('sapi');
      const existingNums = new Set(sapi.map((s) => s.nomor));
      for (let i = 1; i <= 30; i += 1) {
        const nomor = String(i).padStart(2, '0');
        if (!existingNums.has(nomor)) {
          await this.put('sapi', {
            nomor,
            nama: '',
            statusReproduksi: 'Siap IB',
            catatan: '',
            updatedAt: Date.now()
          });
        }
      }

      const cats = await this.getAll('kategori_barang');
      if (cats.length === 0) {
        const defaults = ['Katul 1', 'Katul 2', 'Konsentrat', 'Ampas Tahu'];
        for (const nama of defaults) {
          await this.put('kategori_barang', { nama, isBawaan: true });
        }
      }
    },

    async restoreAll(payload) {
      const db = await this.open();
      const stores = [
        'sapi',
        'catatan_ib',
        'kategori_barang',
        'stok_barang',
        'catatan_bebas',
        'produksi_susu',
        'transaksi_keuangan'
      ];
      await new Promise((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        stores.forEach((s) => tx.objectStore(s).clear());

        (payload.sapi || []).forEach((item) => tx.objectStore('sapi').put(item));
        (payload.catatanIb || []).forEach((item) => tx.objectStore('catatan_ib').put(item));
        (payload.kategoriBarang || []).forEach((item) => tx.objectStore('kategori_barang').put(item));
        (payload.stokBarang || []).forEach((item) => tx.objectStore('stok_barang').put(item));
        (payload.catatanBebas || []).forEach((item) => tx.objectStore('catatan_bebas').put(item));
        (payload.produksiSusu || []).forEach((item) => tx.objectStore('produksi_susu').put(item));
        (payload.transaksiKeuangan || []).forEach((item) => tx.objectStore('transaksi_keuangan').put(item));

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      await this.ensureSeeded();
    }
  };

  // --- App State ---
  const state = {
    route: 'beranda', // beranda | sapi | detail_sapi | pakan | susu | keuangan | catatan | notifikasi | backup
    selectedCowNomor: '01',
    sapiSearch: '',
    sapiFilter: 'Semua',
    pakanFilter: 'Semua',
    keuanganJenisFilter: 'SEMUA',
    keuanganBulanIni: true,
    catatanFilter: 'Semua',
    notifFilter: 'Semua',
    sapi: [],
    catatanIb: [],
    categories: [],
    stok: [],
    notes: [],
    milkLogs: [],
    transactions: [],
    settings: {
      dailyEnabled: true,
      dailyTime: '07:00',
      lastBackupMillis: 0,
      notifiedKeys: {}
    },
    deferredInstallPrompt: null,
    swRegistration: null
  };

  // --- Data Loader ---
  async function reloadState() {
    const [sapi, ib, cats, stok, notes, milk, tx, settingsRows] = await Promise.all([
      FarmDB.getAll('sapi'),
      FarmDB.getAll('catatan_ib'),
      FarmDB.getAll('kategori_barang'),
      FarmDB.getAll('stok_barang'),
      FarmDB.getAll('catatan_bebas'),
      FarmDB.getAll('produksi_susu'),
      FarmDB.getAll('transaksi_keuangan'),
      FarmDB.getAll('settings')
    ]);

    state.sapi = sapi.sort((a, b) => a.nomor.localeCompare(b.nomor));
    state.catatanIb = ib.sort((a, b) => b.tanggalIb.localeCompare(a.tanggalIb) || b.id - a.id);
    state.categories = cats.sort((a, b) => Number(b.isBawaan) - Number(a.isBawaan) || a.nama.localeCompare(b.nama));
    state.stok = stok.sort((a, b) => a.tanggalHabis.localeCompare(b.tanggalHabis) || b.id - a.id);
    state.notes = notes.sort((a, b) => Number(a.sudahSelesai) - Number(b.sudahSelesai) || (b.id - a.id));
    state.milkLogs = milk.sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.id - a.id);
    state.transactions = tx.sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.id - a.id);

    const prefRow = settingsRows.find((r) => r.key === 'app_settings');
    if (prefRow && prefRow.value) {
      state.settings = { ...state.settings, ...prefRow.value };
    }
  }

  async function saveSettings() {
    await FarmDB.put('settings', { key: 'app_settings', value: state.settings });
  }

  // --- Alerts & Notifications Engine ---
  function collectAlerts() {
    const today = todayIso();
    const nowMs = Date.now();
    const alerts = [];

    const latestIbByCow = new Map();
    for (const ib of state.catatanIb) {
      const prev = latestIbByCow.get(ib.sapiNomor);
      if (!prev || ib.ibKe > prev.ibKe) {
        latestIbByCow.set(ib.sapiNomor, ib);
      }
    }

    for (const ib of latestIbByCow.values()) {
      if (ib.hasilPkb === 'Bunting') {
        const daysToHpl = diffDaysIso(ib.hplTanggal, today);
        if (daysToHpl <= 21) {
          alerts.push({
            id: `hpl_${ib.id}`,
            category: 'Jadwal HPL',
            urgency: daysToHpl <= 3 ? 0 : daysToHpl <= 14 ? 1 : 2,
            title: `HPL Sapi ${ib.sapiNomor} (${formatRelativeDays(ib.hplTanggal, today)})`,
            message: `Perkiraan lahir 283 hari dari IB ke-${ib.ibKe}: ${formatIndoDate(ib.hplTanggal)}. Siapkan kandang melahirkan.`,
            dateLabel: formatIndoDate(ib.hplTanggal),
            cowNomor: ib.sapiNomor
          });
        }
      } else if (ib.hasilPkb === 'Belum Diperiksa') {
        const daysToPkb = diffDaysIso(ib.tanggalPkb, today);
        if (daysToPkb <= 7) {
          alerts.push({
            id: `pkb_${ib.id}`,
            category: 'Pemeriksaan Kebuntingan',
            urgency: daysToPkb <= 1 ? 0 : 1,
            title: `Cek PKB Sapi ${ib.sapiNomor} (${formatRelativeDays(ib.tanggalPkb, today)})`,
            message: `Jadwal PKB (+60 hari pasca IB ke-${ib.ibKe}) pada ${formatIndoDate(ib.tanggalPkb)}.`,
            dateLabel: formatIndoDate(ib.tanggalPkb),
            cowNomor: ib.sapiNomor
          });
        }
        const birahiIso = addDaysIso(ib.tanggalIb, BIRAHI_DAYS);
        const daysToBirahi = diffDaysIso(birahiIso, today);
        if (daysToBirahi >= -2 && daysToBirahi <= 3) {
          alerts.push({
            id: `birahi_${ib.id}`,
            category: 'Jadwal IB / Birahi',
            urgency: daysToBirahi <= 0 ? 0 : 1,
            title: `Pantau Birahi Sapi ${ib.sapiNomor}`,
            message: `Siklus 21 hari pasca IB ke-${ib.ibKe} jatuh ${formatRelativeDays(birahiIso, today)}. Siapkan jadwal IB ulang bila birahi.`,
            dateLabel: formatIndoDate(birahiIso),
            cowNomor: ib.sapiNomor
          });
        }
      } else if (ib.hasilPkb === 'Tidak Bunting') {
        alerts.push({
          id: `ulang_${ib.id}`,
          category: 'Jadwal IB / Birahi',
          urgency: 0,
          title: `Jadwal IB Ulang Sapi ${ib.sapiNomor}`,
          message: `Hasil PKB IB ke-${ib.ibKe} tidak bunting. Segera jadwalkan IB berikutnya.`,
          dateLabel: 'Segera',
          cowNomor: ib.sapiNomor
        });
      }
    }

    for (const s of state.stok) {
      const daysLeft = diffDaysIso(s.tanggalHabis, today);
      if (s.jumlah <= 0 || s.jumlah <= s.batasMinimum) {
        alerts.push({
          id: `stok_low_${s.id}`,
          category: 'Stok Pakan & Barang',
          urgency: s.jumlah <= 0 ? 0 : 1,
          title: s.jumlah <= 0 ? `Stok Habis: ${s.namaBarang}` : `Stok Menipis: ${s.namaBarang}`,
          message: `Kategori ${s.kategoriNama} tersisa ${formatNumber(s.jumlah)} ${s.satuan} (batas min ${formatNumber(s.batasMinimum)} ${s.satuan}).`,
          dateLabel: formatIndoDate(s.tanggalHabis)
        });
      }
      if (daysLeft <= 3) {
        alerts.push({
          id: `stok_exp_${s.id}`,
          category: 'Stok Pakan & Barang',
          urgency: daysLeft <= 0 ? 0 : 1,
          title: `Tanggal Habis ${s.namaBarang} (${formatRelativeDays(s.tanggalHabis, today)})`,
          message: `Kategori ${s.kategoriNama} diperkirakan habis pada ${formatIndoDate(s.tanggalHabis)}.`,
          dateLabel: formatIndoDate(s.tanggalHabis)
        });
      }
    }

    for (const note of state.notes) {
      if (!note.sudahSelesai && note.pengingatAktif && note.waktuPengingat) {
        const reminderMs = new Date(note.waktuPengingat).getTime();
        if (!Number.isNaN(reminderMs)) {
          const diffHrs = (reminderMs - nowMs) / 3600000;
          if (diffHrs <= 48) {
            const cowTag = note.sapiNomor && note.sapiNomor !== 'Umum' ? `Sapi ${note.sapiNomor} • ` : '';
            alerts.push({
              id: `note_${note.id}`,
              category: 'Catatan Pengingat',
              urgency: reminderMs <= nowMs ? 0 : 1,
              title: `Pengingat: ${note.judul}`,
              message: `${cowTag}${note.isi || 'Jadwal pengingat catatan ternak'}`,
              dateLabel: formatDateTimeLocal(note.waktuPengingat),
              noteId: note.id
            });
          }
        }
      }
    }

    return alerts.sort((a, b) => a.urgency - b.urgency);
  }

  async function dispatchBrowserNotification(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const options = {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: tag || `smartfarm-${Date.now()}`,
      renotify: true
    };
    try {
      if (state.swRegistration && state.swRegistration.showNotification) {
        await state.swRegistration.showNotification(title, options);
      } else {
        new Notification(title, options);
      }
    } catch (_) {
      // Abaikan jika browser membatasi di mode tertentu
    }
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) {
      showToast('Browser ini belum mendukung notifikasi.');
      return;
    }
    const res = await Notification.requestPermission();
    if (res === 'granted') {
      showToast('Izin notifikasi diaktifkan!');
      await dispatchBrowserNotification(
        'Catatan Ternak Smart Farm',
        'Notifikasi aktif! Pengingat IB, PKB, HPL, stok pakan, dan catatan akan muncul otomatis.',
        'welcome-notif'
      );
    } else {
      showToast('Izin notifikasi ditolak di browser.');
    }
    render();
  }

  async function checkDueRemindersAutomatically() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = Date.now();
    const today = todayIso();
    let changed = false;

    for (const note of state.notes) {
      if (!note.sudahSelesai && note.pengingatAktif && note.waktuPengingat) {
        const dueMs = new Date(note.waktuPengingat).getTime();
        const key = `note_${note.id}_${note.waktuPengingat}`;
        if (!Number.isNaN(dueMs) && dueMs <= now && !state.settings.notifiedKeys[key]) {
          const prefix = note.sapiNomor && note.sapiNomor !== 'Umum' ? `Sapi ${note.sapiNomor} • ` : '';
          await dispatchBrowserNotification(
            `Pengingat: ${note.judul}`,
            `${prefix}${note.isi || 'Waktunya menjalankan catatan peternakan.'}`,
            key
          );
          state.settings.notifiedKeys[key] = true;
          changed = true;
        }
      }
    }

    if (state.settings.dailyEnabled) {
      const [hh, mm] = (state.settings.dailyTime || '07:00').split(':').map(Number);
      const d = new Date();
      const passedDailyTime = d.getHours() > hh || (d.getHours() === hh && d.getMinutes() >= mm);
      const dailyKey = `daily_${today}`;
      if (passedDailyTime && !state.settings.notifiedKeys[dailyKey]) {
        const alerts = collectAlerts();
        if (alerts.length > 0) {
          await dispatchBrowserNotification(
            `${alerts[0].title}${alerts.length > 1 ? ` (+${alerts.length - 1} lainnya)` : ''}`,
            alerts[0].message,
            dailyKey
          );
        }
        state.settings.notifiedKeys[dailyKey] = true;
        changed = true;
      }
    }

    if (changed) await saveSettings();
  }

  // --- Toast & Modal Helpers ---
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function closeModal() {
    const root = document.getElementById('modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function openModal(html, onBind) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="modal-sheet">${html}</div>`;
    root.classList.remove('hidden');
    root.onclick = (e) => {
      if (e.target === root) closeModal();
    };
    if (onBind) onBind(root.querySelector('.modal-sheet'));
  }

  // --- Navigation ---
  function navigate(route, cowNomor) {
    state.route = route;
    if (cowNomor) state.selectedCowNomor = cowNomor;
    window.scrollTo({ top: 0, behavior: 'instant' });
    render();
  }

  // --- Render Views ---
  function render() {
    const appShell = document.getElementById('app');
    const subHeader = document.getElementById('sub-header');
    const main = document.getElementById('main-content');
    const bottomNav = document.getElementById('bottom-nav');

    const topTabs = ['beranda', 'sapi', 'pakan', 'susu', 'keuangan'];
    const isTopTab = topTabs.includes(state.route);

    appShell.classList.toggle('in-subview', !isTopTab);
    bottomNav.classList.toggle('hidden', !isTopTab);
    subHeader.classList.toggle('hidden', isTopTab);

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === state.route);
    });

    if (!isTopTab) {
      renderSubHeader(subHeader);
    }

    switch (state.route) {
      case 'beranda':
        renderBeranda(main);
        break;
      case 'sapi':
        renderSapi(main);
        break;
      case 'detail_sapi':
        renderDetailSapi(main);
        break;
      case 'pakan':
        renderPakan(main);
        break;
      case 'susu':
        renderSusu(main);
        break;
      case 'keuangan':
        renderKeuangan(main);
        break;
      case 'catatan':
        renderCatatan(main);
        break;
      case 'notifikasi':
        renderNotifikasi(main);
        break;
      case 'backup':
        renderBackup(main);
        break;
      default:
        renderBeranda(main);
    }
  }

  function renderSubHeader(container) {
    let title = '';
    let sub = '';
    let backTo = 'beranda';
    let rightActionHtml = '';

    if (state.route === 'detail_sapi') {
      const cow = state.sapi.find((s) => s.nomor === state.selectedCowNomor);
      const ibCount = state.catatanIb.filter((i) => i.sapiNomor === state.selectedCowNomor).length;
      title = cow && cow.nama ? `Sapi ${cow.nomor} • ${cow.nama}` : `Sapi Nomor ${state.selectedCowNomor}`;
      sub = `Total IB: ${ibCount} kali`;
      backTo = 'sapi';
      rightActionHtml = `<button type="button" class="btn btn-outline btn-sm" id="btn-edit-cow">Ubah Info</button>`;
    } else if (state.route === 'catatan') {
      title = 'Catatan Bebas & Pengingat';
      sub = `${state.notes.filter((n) => !n.sudahSelesai).length} aktif`;
    } else if (state.route === 'notifikasi') {
      title = 'Jadwal & Notifikasi';
      sub = `${collectAlerts().length} pengingat aktif`;
    } else if (state.route === 'backup') {
      title = 'Backup & Pulihkan Data';
      sub = 'IndexedDB Lokal + Ekspor JSON';
    }

    container.innerHTML = `
      <div class="sub-header-left">
        <button type="button" class="btn-icon" id="btn-back" aria-label="Kembali">←</button>
        <div>
          <h1 class="sub-header-title">${escapeHtml(title)}</h1>
          <div class="sub-header-sub">${escapeHtml(sub)}</div>
        </div>
      </div>
      ${rightActionHtml}
    `;

    container.querySelector('#btn-back').onclick = () => navigate(backTo);
    const editCowBtn = container.querySelector('#btn-edit-cow');
    if (editCowBtn) editCowBtn.onclick = () => openEditCowModal(state.selectedCowNomor);
  }

  function renderBeranda(main) {
    const today = todayIso();
    const monthPrefix = currentMonthPrefix();
    const alerts = collectAlerts();
    const pregnantCount = state.sapi.filter((s) => s.statusReproduksi === 'Bunting').length;
    const pkbCount = state.sapi.filter((s) => s.statusReproduksi === 'Menunggu PKB').length;
    const activeNotesCount = state.notes.filter((n) => !n.sudahSelesai).length;

    const todayLogs = state.milkLogs.filter((m) => m.tanggal === today);
    const todayPagi = todayLogs.reduce((a, b) => a + b.literPagi, 0);
    const todaySore = todayLogs.reduce((a, b) => a + b.literSore, 0);
    const todayTotal = todayPagi + todaySore;

    const monthTx = state.transactions.filter((t) => t.tanggal.startsWith(monthPrefix));
    const monthIn = monthTx.filter((t) => t.jenis === 'PEMASUKAN').reduce((a, b) => a + b.nominal, 0);
    const monthOut = monthTx.filter((t) => t.jenis === 'PENGELUARAN').reduce((a, b) => a + b.nominal, 0);
    const monthBal = monthIn - monthOut;

    const notifPermission = 'Notification' in window ? Notification.permission : 'unsupported';
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    main.innerHTML = `
      <section class="hero-card">
        <div class="hero-top">
          <div>
            <div class="hero-kicker">CATATAN TERNAK • PWA OFFLINE</div>
            <h1 class="hero-title">Smart Farm Sapi Perah</h1>
            <div class="hero-date">${escapeHtml(formatIndoDateFull(today))}</div>
          </div>
          <button type="button" class="btn-bell" id="btn-open-notif" aria-label="Notifikasi">
            🔔
            ${alerts.length > 0 ? `<span class="badge-count">${Math.min(alerts.length, 99)}</span>` : ''}
          </button>
        </div>

        <div class="hero-metrics">
          <button type="button" class="hero-metric-box" id="hero-sapi">
            <div class="hero-metric-label">Total Sapi</div>
            <div class="hero-metric-val mono">${state.sapi.length} Ekor</div>
            <div class="hero-metric-sub">${pregnantCount} Bunting • ${pkbCount} PKB</div>
          </button>
          <button type="button" class="hero-metric-box" id="hero-susu">
            <div class="hero-metric-label">Susu Hari Ini</div>
            <div class="hero-metric-val mono">${formatNumber(todayTotal)} L</div>
            <div class="hero-metric-sub">Pagi ${formatNumber(todayPagi)} • Sore ${formatNumber(todaySore)}</div>
          </button>
        </div>
      </section>

      ${!isStandalone ? `
        <section class="card card-tinted">
          <div class="row-between">
            <div>
              <strong>Pasang Aplikasi di HP Android</strong>
              <div class="muted">${state.deferredInstallPrompt
                ? 'Ketuk tombol Pasang untuk menambahkan ikon ke Layar Utama tanpa komputer.'
                : 'Buka di Chrome lalu ketuk menu ⋮ → "Tambahkan ke Layar Utama" (Install App).'}</div>
            </div>
            ${state.deferredInstallPrompt
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-install-pwa">Pasang</button>`
              : ''}
          </div>
        </section>
      ` : ''}

      ${notifPermission !== 'granted' && notifPermission !== 'unsupported' ? `
        <section class="card card-warning">
          <div class="row-between">
            <div>
              <strong>Aktifkan Izin Notifikasi Android</strong>
              <div class="muted">Agar pengingat IB, PKB, HPL, stok pakan, & catatan dapat muncul.</div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-allow-notif">Izinkan</button>
          </div>
        </section>
      ` : ''}

      <section class="grid-3">
        <button type="button" class="shortcut-card" id="go-catatan">
          <span class="shortcut-icon">📝</span>
          <span class="shortcut-title">Catatan</span>
          <span class="pill pill-mint">${activeNotesCount > 0 ? `${activeNotesCount} Aktif` : 'Pengingat'}</span>
        </button>
        <button type="button" class="shortcut-card" id="go-notifikasi">
          <span class="shortcut-icon">⏰</span>
          <span class="shortcut-title">Notifikasi</span>
          <span class="pill ${alerts.length > 0 ? 'pill-warning' : 'pill-mint'}">${alerts.length > 0 ? `${alerts.length} Jadwal` : 'Aman'}</span>
        </button>
        <button type="button" class="shortcut-card" id="go-backup">
          <span class="shortcut-icon">💾</span>
          <span class="shortcut-title">Backup</span>
          <span class="pill pill-mint">JSON</span>
        </button>
      </section>

      <section class="card card-clickable" id="go-keuangan-card">
        <div class="row-between">
          <div>
            <div class="muted">Kas Bulan Ini (${escapeHtml(currentMonthName())})</div>
            <div class="mono" style="font-size:20px;font-weight:800;color:${monthBal >= 0 ? 'var(--success-text)' : 'var(--danger-text)'}">
              ${formatRupiah(monthBal)}
            </div>
          </div>
          <span class="pill pill-mint">Lihat Kas →</span>
        </div>
        <div class="grid-2" style="margin-top:8px;font-size:12px;">
          <div style="color:var(--success-text);font-weight:700;">Masuk: ${formatRupiah(monthIn)}</div>
          <div style="color:var(--danger-text);font-weight:700;">Keluar: ${formatRupiah(monthOut)}</div>
        </div>
      </section>

      <div class="row-between">
        <h2 class="section-title">Pengingat & Jadwal Aktif</h2>
        <button type="button" class="btn btn-outline btn-sm" id="btn-lihat-notif">Lihat Semua</button>
      </div>

      ${alerts.length === 0 ? `
        <section class="card">
          <strong>✅ Semua Jadwal Terkendali</strong>
          <div class="muted" style="margin-top:4px;">Belum ada jadwal IB, PKB, HPL dekat, atau stok pakan yang menipis.</div>
        </section>
      ` : alerts.slice(0, 5).map((a) => renderAlertCardHtml(a)).join('')}
    `;

    main.querySelector('#btn-open-notif').onclick = () => navigate('notifikasi');
    main.querySelector('#hero-sapi').onclick = () => navigate('sapi');
    main.querySelector('#hero-susu').onclick = () => navigate('susu');
    main.querySelector('#go-catatan').onclick = () => navigate('catatan');
    main.querySelector('#go-notifikasi').onclick = () => navigate('notifikasi');
    main.querySelector('#go-backup').onclick = () => navigate('backup');
    main.querySelector('#go-keuangan-card').onclick = () => navigate('keuangan');
    main.querySelector('#btn-lihat-notif').onclick = () => navigate('notifikasi');

    const allowBtn = main.querySelector('#btn-allow-notif');
    if (allowBtn) allowBtn.onclick = requestNotificationPermission;

    const installBtn = main.querySelector('#btn-install-pwa');
    if (installBtn && state.deferredInstallPrompt) {
      installBtn.onclick = async () => {
        state.deferredInstallPrompt.prompt();
        await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
        render();
      };
    }

    bindAlertCardClicks(main);
  }

  function renderAlertCardHtml(a) {
    const pillCls = a.urgency === 0 ? 'pill-danger' : a.urgency === 1 ? 'pill-warning' : 'pill-mint';
    return `
      <section class="card card-clickable alert-card" data-cow="${escapeHtml(a.cowNomor || '')}" data-cat="${escapeHtml(a.category)}">
        <div class="row-between">
          <span class="pill ${pillCls}">${escapeHtml(a.category)}</span>
          <span class="muted mono">${escapeHtml(a.dateLabel)}</span>
        </div>
        <div style="font-weight:700;margin-top:6px;">${escapeHtml(a.title)}</div>
        <div class="muted" style="margin-top:2px;">${escapeHtml(a.message)}</div>
      </section>
    `;
  }

  function bindAlertCardClicks(container) {
    container.querySelectorAll('.alert-card').forEach((card) => {
      card.onclick = () => {
        const cow = card.dataset.cow;
        const cat = card.dataset.cat;
        if (cow && cat !== 'Catatan Pengingat') {
          navigate('detail_sapi', cow);
        } else if (cat === 'Stok Pakan & Barang') {
          navigate('pakan');
        } else if (cat === 'Catatan Pengingat') {
          navigate('catatan');
        } else {
          navigate('notifikasi');
        }
      };
    });
  }

  function statusPillClass(status) {
    if (status === 'Bunting') return 'pill-success';
    if (status === 'Menunggu PKB') return 'pill-warning';
    return 'pill-mint';
  }

  function renderSapi(main) {
    const q = state.sapiSearch.trim().toLowerCase();
    const ibByCow = new Map();
    for (const ib of state.catatanIb) {
      if (!ibByCow.has(ib.sapiNomor)) ibByCow.set(ib.sapiNomor, []);
      ibByCow.get(ib.sapiNomor).push(ib);
    }

    const filtered = state.sapi.filter((s) => {
      const okStatus = state.sapiFilter === 'Semua' || s.statusReproduksi === state.sapiFilter;
      const okQ = !q || s.nomor.includes(q) || (s.nama || '').toLowerCase().includes(q) || `sapi ${s.nomor}`.includes(q);
      return okStatus && okQ;
    });

    const filters = ['Semua', ...STATUS_REPRODUKSI];

    main.innerHTML = `
      <section class="card">
        <h1 class="section-title" style="font-size:18px;">Data Sapi Perah (01–30)</h1>
        <div class="muted" style="margin-bottom:10px;">Ketuk nomor sapi untuk mencatat IB berkali-kali, PKB, & HPL 283 hari.</div>
        <input type="search" class="input" id="sapi-search" placeholder="Cari nomor 01–30 atau nama sapi..." value="${escapeHtml(state.sapiSearch)}" />
        <div class="chips-scroll" style="margin-top:10px;">
          ${filters.map((f) => {
            const cnt = f === 'Semua' ? state.sapi.length : state.sapi.filter((x) => x.statusReproduksi === f).length;
            return `<button type="button" class="chip ${state.sapiFilter === f ? 'active' : ''}" data-filter="${escapeHtml(f)}">${escapeHtml(f)} (${cnt})</button>`;
          }).join('')}
        </div>
      </section>

      ${filtered.map((s) => {
        const ibs = ibByCow.get(s.nomor) || [];
        const latest = ibs[0];
        let infoLine = '';
        if (latest) {
          if (latest.hasilPkb === 'Bunting') {
            infoLine = `HPL: ${formatIndoDate(latest.hplTanggal)} (${formatRelativeDays(latest.hplTanggal)})`;
          } else if (latest.hasilPkb === 'Belum Diperiksa') {
            infoLine = `PKB: ${formatIndoDate(latest.tanggalPkb)} • HPL: ${formatIndoDate(latest.hplTanggal)}`;
          } else {
            infoLine = `IB ke-${latest.ibKe}: ${formatIndoDate(latest.tanggalIb)} (Tidak Bunting)`;
          }
        }
        return `
          <section class="card card-clickable cow-row" data-nomor="${escapeHtml(s.nomor)}">
            <div class="row-between">
              <div class="row-gap" style="min-width:0;flex:1;">
                <div class="cow-badge mono ${s.statusReproduksi === 'Bunting' ? 'pregnant' : ''}">${escapeHtml(s.nomor)}</div>
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:700;">${s.nama ? `Sapi ${escapeHtml(s.nomor)} • ${escapeHtml(s.nama)}` : `Sapi Nomor ${escapeHtml(s.nomor)}`}</div>
                  <div class="row-gap" style="margin-top:4px;flex-wrap:wrap;">
                    <span class="pill ${statusPillClass(s.statusReproduksi)}">${escapeHtml(s.statusReproduksi)}</span>
                    ${ibs.length > 0 ? `<span class="pill pill-mint">IB ${ibs.length}x</span>` : ''}
                  </div>
                  ${infoLine ? `<div class="muted" style="margin-top:5px;color:${latest && latest.hasilPkb === 'Bunting' ? 'var(--success-text)' : 'var(--text-secondary)'};font-weight:${latest && latest.hasilPkb === 'Bunting' ? '700' : '400'};">${escapeHtml(infoLine)}</div>` : ''}
                </div>
              </div>
              <span class="muted">›</span>
            </div>
          </section>
        `;
      }).join('')}
    `;

    const searchInput = main.querySelector('#sapi-search');
    searchInput.oninput = (e) => {
      state.sapiSearch = e.target.value;
      render();
      const restored = document.getElementById('sapi-search');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(restored.value.length, restored.value.length);
      }
    };

    main.querySelectorAll('.chip[data-filter]').forEach((btn) => {
      btn.onclick = () => {
        state.sapiFilter = btn.dataset.filter;
        render();
      };
    });

    main.querySelectorAll('.cow-row').forEach((row) => {
      row.onclick = () => navigate('detail_sapi', row.dataset.nomor);
    });
  }

  function renderDetailSapi(main) {
    const cow = state.sapi.find((s) => s.nomor === state.selectedCowNomor) || {
      nomor: state.selectedCowNomor,
      nama: '',
      statusReproduksi: 'Siap IB',
      catatan: ''
    };
    const ibList = state.catatanIb.filter((i) => i.sapiNomor === cow.nomor);
    const latest = ibList[0];

    main.innerHTML = `
      <section class="card">
        <div class="row-between">
          <strong>Status Reproduksi</strong>
          <span class="pill ${statusPillClass(cow.statusReproduksi)}">${escapeHtml(cow.statusReproduksi)}</span>
        </div>
        <div class="chips-scroll" style="margin-top:8px;">
          ${STATUS_REPRODUKSI.map((st) => `
            <button type="button" class="chip ${cow.statusReproduksi === st ? 'active' : ''}" data-set-status="${escapeHtml(st)}">${escapeHtml(st)}</button>
          `).join('')}
        </div>
        ${cow.catatan ? `<div class="muted" style="margin-top:8px;">Catatan: ${escapeHtml(cow.catatan)}</div>` : ''}
      </section>

      ${latest ? `
        <section class="card card-tinted">
          <div style="font-weight:700;">Estimasi Otomatis (IB ke-${latest.ibKe})</div>
          <div class="muted">Tanggal IB: ${escapeHtml(formatIndoDate(latest.tanggalIb))}</div>
          <div class="card" style="margin-top:10px;">
            <div class="muted" style="color:var(--success-text);font-weight:700;">HPL (+283 Hari Setelah IB)</div>
            <div class="mono" style="font-size:20px;font-weight:800;color:var(--green-primary);margin:2px 0;">
              ${escapeHtml(formatIndoDateFull(latest.hplTanggal))}
            </div>
            <div class="muted">${escapeHtml(formatRelativeDays(latest.hplTanggal))}</div>
          </div>
          <div class="grid-2" style="margin-top:8px;">
            <div class="card" style="padding:10px;">
              <div class="muted">Cek Birahi (+21 hr)</div>
              <div class="mono" style="font-weight:700;">${escapeHtml(formatIndoDate(addDaysIso(latest.tanggalIb, BIRAHI_DAYS)))}</div>
            </div>
            <div class="card" style="padding:10px;">
              <div class="muted">Jadwal PKB (+60 hr)</div>
              <div class="mono" style="font-weight:700;">${escapeHtml(formatIndoDate(latest.tanggalPkb))}</div>
            </div>
          </div>
        </section>
      ` : ''}

      <div class="row-between">
        <h2 class="section-title">Riwayat IB (${ibList.length})</h2>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-ib-top">+ Tambah IB</button>
      </div>

      ${ibList.length === 0 ? `
        <section class="card" style="text-align:center;padding:24px 14px;">
          <div style="font-size:28px;">💉</div>
          <strong>Belum Ada Catatan IB</strong>
          <div class="muted" style="margin:6px 0 12px;">Catat IB untuk Sapi ${escapeHtml(cow.nomor)}. HPL (+283 hari) dan jadwal PKB (+60 hari) otomatis dihitung.</div>
          <button type="button" class="btn btn-primary" id="btn-add-ib-empty">Catat IB Pertama</button>
        </section>
      ` : ibList.map((ib) => {
        const pkbCls = ib.hasilPkb === 'Bunting' ? 'pill-success' : ib.hasilPkb === 'Tidak Bunting' ? 'pill-danger' : 'pill-warning';
        return `
          <section class="card">
            <div class="row-between">
              <div class="row-gap">
                <span class="pill pill-mint">IB ke-${ib.ibKe}</span>
                <span class="pill ${pkbCls}">${escapeHtml(ib.hasilPkb)}</span>
              </div>
              <button type="button" class="btn-icon btn-del-ib" data-id="${ib.id}" aria-label="Hapus IB">🗑️</button>
            </div>
            <div style="font-weight:700;margin-top:4px;">Tanggal IB: ${escapeHtml(formatIndoDate(ib.tanggalIb))}</div>
            <div style="font-size:12px;color:var(--green-primary);font-weight:700;margin-top:4px;">
              HPL (+283 hr): ${escapeHtml(formatIndoDate(ib.hplTanggal))} • PKB (+60 hr): ${escapeHtml(formatIndoDate(ib.tanggalPkb))}
            </div>
            ${(ib.kodeStraw || ib.petugas) ? `<div class="muted" style="margin-top:4px;">${ib.kodeStraw ? `Straw: ${escapeHtml(ib.kodeStraw)}` : ''}${ib.kodeStraw && ib.petugas ? ' • ' : ''}${ib.petugas ? `Petugas: ${escapeHtml(ib.petugas)}` : ''}</div>` : ''}
            ${ib.catatan ? `<div class="muted" style="margin-top:4px;">${escapeHtml(ib.catatan)}</div>` : ''}
            <div class="muted" style="margin-top:10px;">Perbarui Hasil PKB:</div>
            <div class="chips-scroll" style="margin-top:4px;">
              ${HASIL_PKB.map((opt) => `
                <button type="button" class="chip ${ib.hasilPkb === opt ? 'active' : ''}" data-pkb-id="${ib.id}" data-pkb-val="${escapeHtml(opt)}">${escapeHtml(opt)}</button>
              `).join('')}
            </div>
          </section>
        `;
      }).join('')}

      <button type="button" class="fab" id="fab-add-ib">+ Catat IB</button>
    `;

    main.querySelectorAll('[data-set-status]').forEach((btn) => {
      btn.onclick = async () => {
        await FarmDB.put('sapi', { ...cow, statusReproduksi: btn.dataset.setStatus, updatedAt: Date.now() });
        await reloadState();
        render();
      };
    });

    const addIbHandler = () => openAddIbModal(cow.nomor);
    main.querySelector('#btn-add-ib-top').onclick = addIbHandler;
    main.querySelector('#fab-add-ib').onclick = addIbHandler;
    const emptyBtn = main.querySelector('#btn-add-ib-empty');
    if (emptyBtn) emptyBtn.onclick = addIbHandler;

    main.querySelectorAll('[data-pkb-id]').forEach((btn) => {
      btn.onclick = async () => {
        const id = Number(btn.dataset.pkbId);
        const val = btn.dataset.pkbVal;
        const target = state.catatanIb.find((i) => i.id === id);
        if (!target) return;
        await FarmDB.put('catatan_ib', { ...target, hasilPkb: val });
        const newStatus = val === 'Bunting' ? 'Bunting' : val === 'Tidak Bunting' ? 'Siap IB' : 'Menunggu PKB';
        await FarmDB.put('sapi', { ...cow, statusReproduksi: newStatus, updatedAt: Date.now() });
        await reloadState();
        showToast(`Status PKB diubah menjadi ${val}`);
        render();
      };
    });

    main.querySelectorAll('.btn-del-ib').forEach((btn) => {
      btn.onclick = async () => {
        const id = Number(btn.dataset.id);
        await FarmDB.delete('catatan_ib', id);
        await reloadState();
        showToast('Catatan IB dihapus');
        render();
      };
    });
  }

  function openEditCowModal(nomor) {
    const cow = state.sapi.find((s) => s.nomor === nomor);
    if (!cow) return;
    openModal(`
      <h2 class="section-title">Ubah Info Sapi ${escapeHtml(nomor)}</h2>
      <div>
        <label class="field-label" for="m-cow-name">Nama / Panggilan Sapi</label>
        <input id="m-cow-name" class="input" value="${escapeHtml(cow.nama)}" placeholder="Opsional, misal: Mawar" />
      </div>
      <div>
        <label class="field-label" for="m-cow-note">Catatan Khusus Sapi</label>
        <textarea id="m-cow-note" class="textarea" placeholder="Catatan kesehatan atau produksi...">${escapeHtml(cow.catatan)}</textarea>
      </div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="m-save">Simpan</button>
      </div>
    `, (sheet) => {
      sheet.querySelector('#m-cancel').onclick = closeModal;
      sheet.querySelector('#m-save').onclick = async () => {
        const nama = sheet.querySelector('#m-cow-name').value.trim();
        const catatan = sheet.querySelector('#m-cow-note').value.trim();
        await FarmDB.put('sapi', { ...cow, nama, catatan, updatedAt: Date.now() });
        await reloadState();
        closeModal();
        showToast(`Data Sapi ${nomor} diperbarui`);
        render();
      };
    });
  }

  function openAddIbModal(sapiNomor) {
    const existing = state.catatanIb.filter((i) => i.sapiNomor === sapiNomor);
    const nextIbKe = existing.reduce((max, i) => Math.max(max, i.ibKe), 0) + 1;
    const defDate = todayIso();

    openModal(`
      <h2 class="section-title">Catat IB ke-${nextIbKe} • Sapi ${escapeHtml(sapiNomor)}</h2>
      <div>
        <label class="field-label" for="m-ib-date">Tanggal IB</label>
        <input id="m-ib-date" type="date" class="input" value="${defDate}" />
      </div>
      <div class="card card-tinted" id="m-ib-preview"></div>
      <div>
        <label class="field-label" for="m-ib-straw">Kode Straw / Pejantan</label>
        <input id="m-ib-straw" class="input" placeholder="Misal: FH-01 / Limousin" />
      </div>
      <div>
        <label class="field-label" for="m-ib-petugas">Nama Petugas / Inseminator</label>
        <input id="m-ib-petugas" class="input" placeholder="Opsional" />
      </div>
      <div>
        <label class="field-label" for="m-ib-note">Catatan</label>
        <textarea id="m-ib-note" class="textarea" placeholder="Opsional"></textarea>
      </div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="m-save">Simpan IB</button>
      </div>
    `, (sheet) => {
      const dateInput = sheet.querySelector('#m-ib-date');
      const preview = sheet.querySelector('#m-ib-preview');

      const updatePreview = () => {
        const tgl = dateInput.value || todayIso();
        const hpl = addDaysIso(tgl, HPL_DAYS);
        const pkb = addDaysIso(tgl, PKB_DAYS);
        const birahi = addDaysIso(tgl, BIRAHI_DAYS);
        preview.innerHTML = `
          <div style="font-weight:800;color:var(--green-primary);">Perkiraan HPL (+283 hari): ${escapeHtml(formatIndoDate(hpl))}</div>
          <div class="muted">Jadwal PKB (+60 hari): ${escapeHtml(formatIndoDate(pkb))}</div>
          <div class="muted">Cek Birahi (+21 hari): ${escapeHtml(formatIndoDate(birahi))}</div>
        `;
      };
      updatePreview();
      dateInput.oninput = updatePreview;

      sheet.querySelector('#m-cancel').onclick = closeModal;
      sheet.querySelector('#m-save').onclick = async () => {
        const tgl = dateInput.value || todayIso();
        const hplTanggal = addDaysIso(tgl, HPL_DAYS);
        const tanggalPkb = addDaysIso(tgl, PKB_DAYS);
        await FarmDB.put('catatan_ib', {
          sapiNomor,
          ibKe: nextIbKe,
          tanggalIb: tgl,
          kodeStraw: sheet.querySelector('#m-ib-straw').value.trim(),
          petugas: sheet.querySelector('#m-ib-petugas').value.trim(),
          tanggalPkb,
          hasilPkb: 'Belum Diperiksa',
          hplTanggal,
          catatan: sheet.querySelector('#m-ib-note').value.trim(),
          createdAt: Date.now()
        });
        const cow = state.sapi.find((s) => s.nomor === sapiNomor);
        if (cow) {
          await FarmDB.put('sapi', { ...cow, statusReproduksi: 'Menunggu PKB', updatedAt: Date.now() });
        }
        await reloadState();
        closeModal();
        showToast(`IB ke-${nextIbKe} tersimpan • HPL: ${formatIndoDate(hplTanggal)}`);
        await dispatchBrowserNotification(
          `IB ke-${nextIbKe} Sapi ${sapiNomor} Dicatat`,
          `Jadwal PKB: ${formatIndoDate(tanggalPkb)} • Perkiraan Lahir (HPL): ${formatIndoDate(hplTanggal)}`,
          `ib_${sapiNomor}_${nextIbKe}`
        );
        render();
      };
    });
  }

  function renderPakan(main) {
    const today = todayIso();
    const filtered = state.pakanFilter === 'Semua'
      ? state.stok
      : state.stok.filter((s) => s.kategoriNama.toLowerCase() === state.pakanFilter.toLowerCase());

    const lowCount = state.stok.filter((s) => s.jumlah <= s.batasMinimum).length;
    const expCount = state.stok.filter((s) => diffDaysIso(s.tanggalHabis, today) <= 3).length;

    main.innerHTML = `
      <section class="card">
        <div class="row-between">
          <div>
            <h1 class="section-title" style="font-size:18px;">Stok Pakan & Barang</h1>
            <div class="muted">${state.stok.length} barang • ${lowCount} menipis • ${expCount} hampir habis</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btn-manage-cat">Kategori</button>
        </div>
        <div class="chips-scroll" style="margin-top:10px;">
          <button type="button" class="chip ${state.pakanFilter === 'Semua' ? 'active' : ''}" data-cat="Semua">Semua (${state.stok.length})</button>
          ${state.categories.map((c) => {
            const cnt = state.stok.filter((s) => s.kategoriNama.toLowerCase() === c.nama.toLowerCase()).length;
            return `<button type="button" class="chip ${state.pakanFilter === c.nama ? 'active' : ''}" data-cat="${escapeHtml(c.nama)}">${escapeHtml(c.nama)} (${cnt})</button>`;
          }).join('')}
          <button type="button" class="chip" id="chip-add-cat">+ Kategori</button>
        </div>
      </section>

      ${filtered.length === 0 ? `
        <section class="card" style="text-align:center;padding:24px 14px;">
          <div style="font-size:28px;">🌾</div>
          <strong>Belum Ada Catatan Stok</strong>
          <div class="muted" style="margin:6px 0 12px;">Catat Katul 1, Katul 2, Konsentrat, Ampas Tahu, atau kategori tambahan lengkap dengan tanggal beli & tanggal habis.</div>
          <button type="button" class="btn btn-primary" id="btn-add-stok-empty">Tambah Stok Barang</button>
        </section>
      ` : filtered.map((s) => {
        const daysLeft = diffDaysIso(s.tanggalHabis, today);
        let statusLbl = 'Stok Aman';
        let statusCls = 'pill-success';
        if (s.jumlah <= 0) { statusLbl = 'Habis'; statusCls = 'pill-danger'; }
        else if (daysLeft < 0) { statusLbl = 'Lewat Tgl Habis'; statusCls = 'pill-danger'; }
        else if (s.jumlah <= s.batasMinimum) { statusLbl = 'Stok Menipis'; statusCls = 'pill-warning'; }
        else if (daysLeft <= 3) { statusLbl = 'Hampir Habis'; statusCls = 'pill-warning'; }

        return `
          <section class="card">
            <div class="row-between">
              <div class="row-gap">
                <span class="pill pill-mint">${escapeHtml(s.kategoriNama)}</span>
                <span class="pill ${statusCls}">${statusLbl}</span>
              </div>
              <div class="row-gap">
                <button type="button" class="btn-icon btn-edit-stok" data-id="${s.id}" aria-label="Ubah">✏️</button>
                <button type="button" class="btn-icon btn-del-stok" data-id="${s.id}" aria-label="Hapus">🗑️</button>
              </div>
            </div>
            <div style="font-weight:700;font-size:16px;margin-top:4px;">${escapeHtml(s.namaBarang)}</div>
            <div class="row-between" style="margin-top:8px;">
              <div>
                <div class="muted">Sisa Jumlah</div>
                <div class="mono" style="font-size:20px;font-weight:800;color:var(--green-primary);">${formatNumber(s.jumlah)} ${escapeHtml(s.satuan)}</div>
              </div>
              <div class="row-gap">
                <button type="button" class="btn btn-outline btn-sm btn-adj" data-id="${s.id}" data-delta="-5">-5</button>
                <button type="button" class="btn btn-outline btn-sm btn-adj" data-id="${s.id}" data-delta="-1">-1</button>
                <button type="button" class="btn btn-primary btn-sm btn-adj" data-id="${s.id}" data-delta="1">+1</button>
              </div>
            </div>
            <div class="card card-tinted" style="padding:10px;margin-top:10px;font-size:12px;">
              <div>Tgl Beli: ${escapeHtml(formatIndoDate(s.tanggalPembelian))} • Tgl Habis: ${escapeHtml(formatIndoDate(s.tanggalHabis))} (${escapeHtml(formatRelativeDays(s.tanggalHabis, today))})</div>
              ${s.hargaBeli > 0 ? `<div class="muted">Harga: ${formatRupiah(s.hargaBeli)} • Batas Min Notif: ${formatNumber(s.batasMinimum)} ${escapeHtml(s.satuan)}</div>` : ''}
              ${s.catatan ? `<div class="muted">Catatan: ${escapeHtml(s.catatan)}</div>` : ''}
            </div>
          </section>
        `;
      }).join('')}

      <button type="button" class="fab" id="fab-add-stok">+ Tambah Stok</button>
    `;

    main.querySelectorAll('.chip[data-cat]').forEach((btn) => {
      btn.onclick = () => {
        state.pakanFilter = btn.dataset.cat;
        render();
      };
    });
    main.querySelector('#btn-manage-cat').onclick = openCategoryModal;
    main.querySelector('#chip-add-cat').onclick = openCategoryModal;
    main.querySelector('#fab-add-stok').onclick = () => openStokModal(null);
    const emptyBtn = main.querySelector('#btn-add-stok-empty');
    if (emptyBtn) emptyBtn.onclick = () => openStokModal(null);

    main.querySelectorAll('.btn-adj').forEach((btn) => {
      btn.onclick = async () => {
        const id = Number(btn.dataset.id);
        const delta = Number(btn.dataset.delta);
        const item = state.stok.find((x) => x.id === id);
        if (!item) return;
        const nextQty = Math.max(0, item.jumlah + delta);
        await FarmDB.put('stok_barang', { ...item, jumlah: nextQty, updatedAt: Date.now() });
        await reloadState();
        if (nextQty <= item.batasMinimum) {
          await dispatchBrowserNotification(
            nextQty <= 0 ? `Stok Habis: ${item.namaBarang}` : `Stok Menipis: ${item.namaBarang}`,
            `${item.kategoriNama} tersisa ${formatNumber(nextQty)} ${item.satuan}. Segera restok!`,
            `stok_${item.id}`
          );
        }
        render();
      };
    });

    main.querySelectorAll('.btn-edit-stok').forEach((btn) => {
      btn.onclick = () => {
        const item = state.stok.find((x) => x.id === Number(btn.dataset.id));
        if (item) openStokModal(item);
      };
    });

    main.querySelectorAll('.btn-del-stok').forEach((btn) => {
      btn.onclick = async () => {
        await FarmDB.delete('stok_barang', Number(btn.dataset.id));
        await reloadState();
        showToast('Stok barang dihapus');
        render();
      };
    });
  }

  function openCategoryModal() {
    openModal(`
      <h2 class="section-title">Kategori Barang & Pakan</h2>
      <div class="row-gap">
        <input id="m-new-cat" class="input" placeholder="Kategori tambahan (misal: Silase)" style="flex:1;" />
        <button type="button" class="btn btn-primary" id="m-add-cat">Tambah</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${state.categories.map((c) => `
          <div class="card row-between" style="padding:10px 12px;">
            <div>
              <strong>${escapeHtml(c.nama)}</strong>
              <div class="muted">${c.isBawaan ? 'Kategori Bawaan' : 'Kategori Tambahan'}</div>
            </div>
            ${!c.isBawaan ? `<button type="button" class="btn-icon btn-del-cat" data-id="${c.id}" aria-label="Hapus">🗑️</button>` : ''}
          </div>
        `).join('')}
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-close">Tutup</button>
      </div>
    `, (sheet) => {
      sheet.querySelector('#m-close').onclick = closeModal;
      sheet.querySelector('#m-add-cat').onclick = async () => {
        const nama = sheet.querySelector('#m-new-cat').value.trim();
        if (!nama) return;
        const exists = state.categories.some((c) => c.nama.toLowerCase() === nama.toLowerCase());
        if (exists) {
          showToast('Kategori sudah ada');
          return;
        }
        await FarmDB.put('kategori_barang', { nama, isBawaan: false });
        await reloadState();
        closeModal();
        showToast(`Kategori "${nama}" ditambahkan`);
        render();
      };
      sheet.querySelectorAll('.btn-del-cat').forEach((btn) => {
        btn.onclick = async () => {
          await FarmDB.delete('kategori_barang', Number(btn.dataset.id));
          await reloadState();
          closeModal();
          openCategoryModal();
          render();
        };
      });
    });
  }

  function openStokModal(initial) {
    const today = todayIso();
    const defCat = initial ? initial.kategoriNama : (state.pakanFilter !== 'Semua' ? state.pakanFilter : (state.categories[0]?.nama || 'Katul 1'));
    const satuanOpts = ['kg', 'sak', 'drum', 'liter', 'iket'];

    openModal(`
      <h2 class="section-title">${initial ? 'Ubah Stok Barang' : 'Tambah Stok Barang'}</h2>
      <div>
        <label class="field-label" for="m-st-cat">Kategori</label>
        <select id="m-st-cat" class="select">
          ${state.categories.map((c) => `<option value="${escapeHtml(c.nama)}" ${c.nama === defCat ? 'selected' : ''}>${escapeHtml(c.nama)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label class="field-label" for="m-st-name">Nama Barang</label>
        <input id="m-st-name" class="input" value="${escapeHtml(initial?.namaBarang || '')}" placeholder="Misal: Katul Halus / Ampas Tahu" />
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label" for="m-st-qty">Jumlah</label>
          <input id="m-st-qty" type="number" step="0.1" class="input" value="${initial ? initial.jumlah : ''}" />
        </div>
        <div>
          <label class="field-label" for="m-st-min">Batas Min Notif</label>
          <input id="m-st-min" type="number" step="0.1" class="input" value="${initial ? initial.batasMinimum : 10}" />
        </div>
      </div>
      <div>
        <label class="field-label" for="m-st-unit">Satuan</label>
        <select id="m-st-unit" class="select">
          ${satuanOpts.map((u) => `<option value="${u}" ${(initial?.satuan || 'kg') === u ? 'selected' : ''}>${u}</option>`).join('')}
        </select>
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label" for="m-st-buy">Tgl Pembelian</label>
          <input id="m-st-buy" type="date" class="input" value="${initial?.tanggalPembelian || today}" />
        </div>
        <div>
          <label class="field-label" for="m-st-exp">Perkiraan Tgl Habis</label>
          <input id="m-st-exp" type="date" class="input" value="${initial?.tanggalHabis || addDaysIso(today, 14)}" />
        </div>
      </div>
      <div>
        <label class="field-label" for="m-st-price">Harga Beli (Rp, Opsional)</label>
        <input id="m-st-price" type="number" class="input" value="${initial?.hargaBeli || ''}" placeholder="0" />
      </div>
      ${!initial ? `
        <label class="row-gap" style="font-size:13px;">
          <input type="checkbox" id="m-st-auto-kas" checked />
          Catat otomatis ke Pengeluaran Kas jika harga diisi
        </label>
      ` : ''}
      <div>
        <label class="field-label" for="m-st-note">Catatan</label>
        <textarea id="m-st-note" class="textarea" placeholder="Opsional">${escapeHtml(initial?.catatan || '')}</textarea>
      </div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="m-save">Simpan</button>
      </div>
    `, (sheet) => {
      sheet.querySelector('#m-cancel').onclick = closeModal;
      sheet.querySelector('#m-save').onclick = async () => {
        const namaBarang = sheet.querySelector('#m-st-name').value.trim();
        const jumlah = parseFloat(sheet.querySelector('#m-st-qty').value);
        if (!namaBarang || Number.isNaN(jumlah)) {
          showToast('Isi nama barang dan jumlah dengan benar');
          return;
        }
        const kategoriNama = sheet.querySelector('#m-st-cat').value;
        const satuan = sheet.querySelector('#m-st-unit').value;
        const batasMinimum = parseFloat(sheet.querySelector('#m-st-min').value) || 10;
        const tanggalPembelian = sheet.querySelector('#m-st-buy').value || today;
        const tanggalHabis = sheet.querySelector('#m-st-exp').value || addDaysIso(today, 14);
        const hargaBeli = parseInt(sheet.querySelector('#m-st-price').value, 10) || 0;
        const catatan = sheet.querySelector('#m-st-note').value.trim();

        const record = {
          ...(initial ? { id: initial.id } : {}),
          kategoriNama,
          namaBarang,
          jumlah,
          satuan,
          batasMinimum,
          tanggalPembelian,
          tanggalHabis,
          hargaBeli,
          catatan,
          updatedAt: Date.now()
        };
        await FarmDB.put('stok_barang', record);

        const autoKas = sheet.querySelector('#m-st-auto-kas');
        if (!initial && autoKas && autoKas.checked && hargaBeli > 0) {
          await FarmDB.put('transaksi_keuangan', {
            jenis: 'PENGELUARAN',
            kategori: `Pembelian ${kategoriNama}`,
            nominal: hargaBeli,
            tanggal: tanggalPembelian,
            keterangan: `Beli ${namaBarang} (${formatNumber(jumlah)} ${satuan})`,
            createdAt: Date.now()
          });
        }

        await reloadState();
        closeModal();
        showToast(`Stok ${namaBarang} disimpan`);
        if (jumlah <= batasMinimum) {
          await dispatchBrowserNotification(`Stok Menipis: ${namaBarang}`, `${kategoriNama} tersisa ${formatNumber(jumlah)} ${satuan}.`, `stok_save_${namaBarang}`);
        }
        render();
      };
    });
  }

  function renderSusu(main) {
    const today = todayIso();
    const monthPrefix = currentMonthPrefix();
    const todayLogs = state.milkLogs.filter((m) => m.tanggal === today);
    const todayPagi = todayLogs.reduce((a, b) => a + b.literPagi, 0);
    const todaySore = todayLogs.reduce((a, b) => a + b.literSore, 0);
    const monthTotal = state.milkLogs
      .filter((m) => m.tanggal.startsWith(monthPrefix))
      .reduce((a, b) => a + b.literPagi + b.literSore, 0);

    const points = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const iso = addDaysIso(today, -offset);
      const logs = state.milkLogs.filter((m) => m.tanggal === iso);
      const pagi = logs.reduce((a, b) => a + b.literPagi, 0);
      const sore = logs.reduce((a, b) => a + b.literSore, 0);
      points.push({ iso, label: formatShortDayMonth(iso), pagi, sore, total: pagi + sore });
    }
    const maxVal = Math.max(10, ...points.map((p) => p.total));

    main.innerHTML = `
      <section class="card card-tinted">
        <div class="row-between">
          <div>
            <div class="muted">Total Susu Hari Ini</div>
            <div class="mono" style="font-size:24px;font-weight:800;color:var(--green-primary);">${formatNumber(todayPagi + todaySore)} L</div>
          </div>
          <div class="card" style="padding:8px 12px;text-align:right;">
            <div class="muted">Bulan Ini</div>
            <div class="mono" style="font-weight:800;">${formatNumber(monthTotal)} L</div>
          </div>
        </div>
        <div class="grid-2" style="margin-top:10px;">
          <div class="card" style="padding:10px;">
            <div class="muted">☀️ Perahan Pagi</div>
            <div class="mono" style="font-size:17px;font-weight:800;">${formatNumber(todayPagi)} L</div>
          </div>
          <div class="card" style="padding:10px;">
            <div class="muted">🌆 Perahan Sore</div>
            <div class="mono" style="font-size:17px;font-weight:800;">${formatNumber(todaySore)} L</div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="row-between">
          <strong>Grafik 7 Hari Terakhir</strong>
          <div class="row-gap" style="font-size:11px;">
            <span style="color:var(--green-bright);font-weight:700;">● Pagi</span>
            <span style="color:var(--green-primary);font-weight:700;">● Sore</span>
          </div>
        </div>
        <div class="chart-bars">
          ${points.map((p) => {
            const pagiPct = Math.round((p.pagi / maxVal) * 100);
            const sorePct = Math.round((p.sore / maxVal) * 100);
            return `
              <div class="chart-col">
                <div class="chart-track">
                  <div class="chart-pagi" style="height:${pagiPct}%"></div>
                  <div class="chart-sore" style="height:${sorePct}%"></div>
                </div>
                <div class="chart-val mono">${formatNumber(p.total)}</div>
                <div class="chart-lbl">${escapeHtml(p.label)}</div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <div class="row-between">
        <h2 class="section-title">Riwayat Pemerahan (${state.milkLogs.length})</h2>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-milk-top">+ Tambah</button>
      </div>

      ${state.milkLogs.length === 0 ? `
        <section class="card" style="text-align:center;padding:24px 14px;">
          <div style="font-size:28px;">🥛</div>
          <strong>Belum Ada Catatan Susu</strong>
          <div class="muted" style="margin:6px 0 12px;">Catat hasil perahan susu pagi dan sore untuk seluruh kandang atau per nomor sapi 01–30.</div>
          <button type="button" class="btn btn-primary" id="btn-add-milk-empty">Catat Susu Sekarang</button>
        </section>
      ` : state.milkLogs.map((m) => `
        <section class="card">
          <div class="row-between">
            <div class="row-gap">
              <span class="pill pill-mint">${m.sapiNomor === 'Semua Sapi' ? 'Semua Sapi' : `Sapi ${escapeHtml(m.sapiNomor)}`}</span>
              <strong>${escapeHtml(formatIndoDate(m.tanggal))}</strong>
            </div>
            <div class="row-gap">
              <button type="button" class="btn-icon btn-edit-milk" data-id="${m.id}" aria-label="Ubah">✏️</button>
              <button type="button" class="btn-icon btn-del-milk" data-id="${m.id}" aria-label="Hapus">🗑️</button>
            </div>
          </div>
          <div class="row-gap" style="margin-top:8px;flex-wrap:wrap;">
            <span class="pill pill-warning">Pagi: ${formatNumber(m.literPagi)} L</span>
            <span class="pill pill-mint">Sore: ${formatNumber(m.literSore)} L</span>
            <span class="pill pill-green">Total: ${formatNumber(m.literPagi + m.literSore)} L</span>
          </div>
          ${m.catatan ? `<div class="muted" style="margin-top:6px;">${escapeHtml(m.catatan)}</div>` : ''}
        </section>
      `).join('')}

      <button type="button" class="fab" id="fab-add-milk">+ Catat Susu</button>
    `;

    main.querySelector('#btn-add-milk-top').onclick = () => openMilkModal(null);
    main.querySelector('#fab-add-milk').onclick = () => openMilkModal(null);
    const emptyBtn = main.querySelector('#btn-add-milk-empty');
    if (emptyBtn) emptyBtn.onclick = () => openMilkModal(null);

    main.querySelectorAll('.btn-edit-milk').forEach((btn) => {
      btn.onclick = () => {
        const log = state.milkLogs.find((x) => x.id === Number(btn.dataset.id));
        if (log) openMilkModal(log);
      };
    });
    main.querySelectorAll('.btn-del-milk').forEach((btn) => {
      btn.onclick = async () => {
        await FarmDB.delete('produksi_susu', Number(btn.dataset.id));
        await reloadState();
        showToast('Catatan susu dihapus');
        render();
      };
    });
  }

  function openMilkModal(initial) {
    const cowOpts = ['Semua Sapi', ...state.sapi.map((s) => s.nomor)];
    openModal(`
      <h2 class="section-title">${initial ? 'Ubah Catatan Susu' : 'Catat Produksi Susu'}</h2>
      <div>
        <label class="field-label" for="m-mk-date">Tanggal Pemerahan</label>
        <input id="m-mk-date" type="date" class="input" value="${initial?.tanggal || todayIso()}" />
      </div>
      <div>
        <label class="field-label" for="m-mk-cow">Pilih Sapi</label>
        <select id="m-mk-cow" class="select">
          ${cowOpts.map((c) => `<option value="${escapeHtml(c)}" ${(initial?.sapiNomor || 'Semua Sapi') === c ? 'selected' : ''}>${c === 'Semua Sapi' ? 'Semua Sapi' : `Sapi ${escapeHtml(c)}`}</option>`).join('')}
        </select>
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label" for="m-mk-pagi">Susu Pagi (Liter)</label>
          <input id="m-mk-pagi" type="number" step="0.1" class="input" value="${initial ? initial.literPagi : ''}" placeholder="0" />
        </div>
        <div>
          <label class="field-label" for="m-mk-sore">Susu Sore (Liter)</label>
          <input id="m-mk-sore" type="number" step="0.1" class="input" value="${initial ? initial.literSore : ''}" placeholder="0" />
        </div>
      </div>
      <div class="card card-tinted" id="m-mk-total" style="font-weight:800;">Total Harian: 0 L</div>
      <div>
        <label class="field-label" for="m-mk-note">Catatan</label>
        <textarea id="m-mk-note" class="textarea" placeholder="Opsional">${escapeHtml(initial?.catatan || '')}</textarea>
      </div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="m-save">Simpan</button>
      </div>
    `, (sheet) => {
      const pagiIn = sheet.querySelector('#m-mk-pagi');
      const soreIn = sheet.querySelector('#m-mk-sore');
      const totalBox = sheet.querySelector('#m-mk-total');
      const updateTotal = () => {
        const p = parseFloat(pagiIn.value) || 0;
        const s = parseFloat(soreIn.value) || 0;
        totalBox.textContent = `Total Harian: ${formatNumber(p + s)} L`;
      };
      updateTotal();
      pagiIn.oninput = updateTotal;
      soreIn.oninput = updateTotal;

      sheet.querySelector('#m-cancel').onclick = closeModal;
      sheet.querySelector('#m-save').onclick = async () => {
        const literPagi = parseFloat(pagiIn.value) || 0;
        const literSore = parseFloat(soreIn.value) || 0;
        if (literPagi + literSore <= 0) {
          showToast('Masukkan jumlah liter pagi atau sore');
          return;
        }
        await FarmDB.put('produksi_susu', {
          ...(initial ? { id: initial.id } : {}),
          tanggal: sheet.querySelector('#m-mk-date').value || todayIso(),
          sapiNomor: sheet.querySelector('#m-mk-cow').value,
          literPagi,
          literSore,
          catatan: sheet.querySelector('#m-mk-note').value.trim(),
          createdAt: initial?.createdAt || Date.now()
        });
        await reloadState();
        closeModal();
        showToast(`Produksi susu ${formatNumber(literPagi + literSore)} L disimpan`);
        render();
      };
    });
  }

  function renderKeuangan(main) {
    const monthPrefix = currentMonthPrefix();
    const scoped = state.keuanganBulanIni
      ? state.transactions.filter((t) => t.tanggal.startsWith(monthPrefix))
      : state.transactions;

    const totalIn = scoped.filter((t) => t.jenis === 'PEMASUKAN').reduce((a, b) => a + b.nominal, 0);
    const totalOut = scoped.filter((t) => t.jenis === 'PENGELUARAN').reduce((a, b) => a + b.nominal, 0);
    const balance = totalIn - totalOut;

    const filtered = state.keuanganJenisFilter === 'SEMUA'
      ? scoped
      : scoped.filter((t) => t.jenis === state.keuanganJenisFilter);

    main.innerHTML = `
      <section class="card card-tinted">
        <div class="muted">${state.keuanganBulanIni ? `Saldo ${escapeHtml(currentMonthName())}` : 'Saldo Keseluruhan'}</div>
        <div class="mono" style="font-size:24px;font-weight:800;color:${balance >= 0 ? 'var(--green-primary)' : 'var(--danger-text)'};">
          ${formatRupiah(balance)}
        </div>
        <div class="grid-2" style="margin-top:10px;">
          <div class="card" style="padding:10px;">
            <div class="muted" style="color:var(--success-text);">Pemasukan</div>
            <div class="mono" style="font-weight:800;color:var(--success-text);">${formatRupiah(totalIn)}</div>
          </div>
          <div class="card" style="padding:10px;">
            <div class="muted" style="color:var(--danger-text);">Pengeluaran</div>
            <div class="mono" style="font-weight:800;color:var(--danger-text);">${formatRupiah(totalOut)}</div>
          </div>
        </div>
      </section>

      <div class="chips-scroll">
        <button type="button" class="chip ${state.keuanganBulanIni ? 'active' : ''}" data-period="month">Bulan Ini</button>
        <button type="button" class="chip ${!state.keuanganBulanIni ? 'active' : ''}" data-period="all">Semua Waktu</button>
        <button type="button" class="chip ${state.keuanganJenisFilter === 'SEMUA' ? 'active' : ''}" data-jenis="SEMUA">Semua</button>
        <button type="button" class="chip ${state.keuanganJenisFilter === 'PEMASUKAN' ? 'active' : ''}" data-jenis="PEMASUKAN">Pemasukan</button>
        <button type="button" class="chip ${state.keuanganJenisFilter === 'PENGELUARAN' ? 'active' : ''}" data-jenis="PENGELUARAN">Pengeluaran</button>
      </div>

      ${filtered.length === 0 ? `
        <section class="card" style="text-align:center;padding:24px 14px;">
          <div style="font-size:28px;">💰</div>
          <strong>Belum Ada Transaksi</strong>
          <div class="muted" style="margin:6px 0 12px;">Catat pemasukan penjualan susu atau pengeluaran pakan, obat, dan jasa IB.</div>
          <button type="button" class="btn btn-primary" id="btn-add-kas-empty">Catat Transaksi</button>
        </section>
      ` : filtered.map((tx) => {
        const isIn = tx.jenis === 'PEMASUKAN';
        return `
          <section class="card">
            <div class="row-between">
              <div class="row-gap">
                <span class="pill ${isIn ? 'pill-success' : 'pill-danger'}">${isIn ? 'Pemasukan' : 'Pengeluaran'}</span>
                <span class="muted">${escapeHtml(formatIndoDate(tx.tanggal))}</span>
              </div>
              <div class="row-gap">
                <button type="button" class="btn-icon btn-edit-tx" data-id="${tx.id}" aria-label="Ubah">✏️</button>
                <button type="button" class="btn-icon btn-del-tx" data-id="${tx.id}" aria-label="Hapus">🗑️</button>
              </div>
            </div>
            <div class="row-between" style="margin-top:6px;">
              <div>
                <strong>${escapeHtml(tx.kategori)}</strong>
                ${tx.keterangan ? `<div class="muted">${escapeHtml(tx.keterangan)}</div>` : ''}
              </div>
              <div class="mono" style="font-weight:800;color:${isIn ? 'var(--success-text)' : 'var(--danger-text)'};">
                ${isIn ? '+ ' : '- '}${formatRupiah(tx.nominal)}
              </div>
            </div>
          </section>
        `;
      }).join('')}

      <button type="button" class="fab" id="fab-add-kas">+ Catat Kas</button>
    `;

    main.querySelectorAll('[data-period]').forEach((btn) => {
      btn.onclick = () => {
        state.keuanganBulanIni = btn.dataset.period === 'month';
        render();
      };
    });
    main.querySelectorAll('[data-jenis]').forEach((btn) => {
      btn.onclick = () => {
        state.keuanganJenisFilter = btn.dataset.jenis;
        render();
      };
    });

    main.querySelector('#fab-add-kas').onclick = () => openTransaksiModal(null);
    const emptyBtn = main.querySelector('#btn-add-kas-empty');
    if (emptyBtn) emptyBtn.onclick = () => openTransaksiModal(null);

    main.querySelectorAll('.btn-edit-tx').forEach((btn) => {
      btn.onclick = () => {
        const tx = state.transactions.find((x) => x.id === Number(btn.dataset.id));
        if (tx) openTransaksiModal(tx);
      };
    });
    main.querySelectorAll('.btn-del-tx').forEach((btn) => {
      btn.onclick = async () => {
        await FarmDB.delete('transaksi_keuangan', Number(btn.dataset.id));
        await reloadState();
        showToast('Transaksi dihapus');
        render();
      };
    });
  }

  function openTransaksiModal(initial) {
    let jenis = initial?.jenis || 'PEMASUKAN';
    openModal(`
      <h2 class="section-title">${initial ? 'Ubah Transaksi' : 'Catat Transaksi Keuangan'}</h2>
      <div class="grid-2">
        <button type="button" class="chip ${jenis === 'PEMASUKAN' ? 'active' : ''}" id="m-tx-in">Pemasukan</button>
        <button type="button" class="chip ${jenis === 'PENGELUARAN' ? 'active' : ''}" id="m-tx-out">Pengeluaran</button>
      </div>
      <div>
        <label class="field-label" for="m-tx-kat">Kategori</label>
        <input id="m-tx-kat" class="input" value="${escapeHtml(initial?.kategori || (jenis === 'PEMASUKAN' ? 'Penjualan Susu' : 'Pakan & Katul'))}" />
      </div>
      <div>
        <label class="field-label" for="m-tx-nom">Nominal (Rp)</label>
        <input id="m-tx-nom" type="number" class="input" value="${initial?.nominal || ''}" placeholder="0" />
      </div>
      <div>
        <label class="field-label" for="m-tx-date">Tanggal</label>
        <input id="m-tx-date" type="date" class="input" value="${initial?.tanggal || todayIso()}" />
      </div>
      <div>
        <label class="field-label" for="m-tx-ket">Keterangan</label>
        <textarea id="m-tx-ket" class="textarea" placeholder="Opsional">${escapeHtml(initial?.keterangan || '')}</textarea>
      </div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="m-save">Simpan</button>
      </div>
    `, (sheet) => {
      const btnIn = sheet.querySelector('#m-tx-in');
      const btnOut = sheet.querySelector('#m-tx-out');
      const katIn = sheet.querySelector('#m-tx-kat');

      btnIn.onclick = () => {
        jenis = 'PEMASUKAN';
        btnIn.classList.add('active');
        btnOut.classList.remove('active');
        if (!initial) katIn.value = 'Penjualan Susu';
      };
      btnOut.onclick = () => {
        jenis = 'PENGELUARAN';
        btnOut.classList.add('active');
        btnIn.classList.remove('active');
        if (!initial) katIn.value = 'Pakan & Katul';
      };

      sheet.querySelector('#m-cancel').onclick = closeModal;
      sheet.querySelector('#m-save').onclick = async () => {
        const kategori = katIn.value.trim();
        const nominal = parseInt(sheet.querySelector('#m-tx-nom').value, 10) || 0;
        if (!kategori || nominal <= 0) {
          showToast('Isi kategori dan nominal lebih dari 0');
          return;
        }
        await FarmDB.put('transaksi_keuangan', {
          ...(initial ? { id: initial.id } : {}),
          jenis,
          kategori,
          nominal,
          tanggal: sheet.querySelector('#m-tx-date').value || todayIso(),
          keterangan: sheet.querySelector('#m-tx-ket').value.trim(),
          createdAt: initial?.createdAt || Date.now()
        });
        await reloadState();
        closeModal();
        showToast(`Transaksi ${kategori} disimpan`);
        render();
      };
    });
  }

  function renderCatatan(main) {
    const filtered = state.notes.filter((n) => {
      if (state.catatanFilter === 'Aktif') return !n.sudahSelesai;
      if (state.catatanFilter === 'Pengingat') return !n.sudahSelesai && n.pengingatAktif;
      if (state.catatanFilter === 'Selesai') return n.sudahSelesai;
      return true;
    });

    main.innerHTML = `
      <div class="chips-scroll">
        ${['Semua', 'Aktif', 'Pengingat', 'Selesai'].map((f) => `
          <button type="button" class="chip ${state.catatanFilter === f ? 'active' : ''}" data-nf="${f}">${f}</button>
        `).join('')}
      </div>

      ${filtered.length === 0 ? `
        <section class="card" style="text-align:center;padding:24px 14px;">
          <div style="font-size:28px;">📝</div>
          <strong>Belum Ada Catatan Bebas</strong>
          <div class="muted" style="margin:6px 0 12px;">Buat catatan tugas kandang atau jadwal vitamin dengan pengingat otomatis.</div>
          <button type="button" class="btn btn-primary" id="btn-add-note-empty">Tambah Catatan</button>
        </section>
      ` : filtered.map((n) => `
        <section class="card">
          <div class="row-between" style="align-items:flex-start;">
            <label class="row-gap" style="flex:1;align-items:flex-start;cursor:pointer;">
              <input type="checkbox" class="note-toggle" data-id="${n.id}" ${n.sudahSelesai ? 'checked' : ''} style="margin-top:4px;width:20px;height:20px;" />
              <div style="flex:1;">
                <div class="row-gap" style="flex-wrap:wrap;margin-bottom:4px;">
                  <span class="pill pill-mint">${n.sapiNomor === 'Umum' ? 'Umum' : `Sapi ${escapeHtml(n.sapiNomor)}`}</span>
                  ${n.sudahSelesai ? `<span class="pill pill-success">Selesai</span>` : (n.pengingatAktif && n.waktuPengingat ? `<span class="pill pill-warning">⏰ ${escapeHtml(formatDateTimeLocal(n.waktuPengingat))}</span>` : '')}
                </div>
                <strong style="${n.sudahSelesai ? 'text-decoration:line-through;' : ''}">${escapeHtml(n.judul)}</strong>
                ${n.isi ? `<div class="muted" style="margin-top:2px;">${escapeHtml(n.isi)}</div>` : ''}
              </div>
            </label>
            <div class="row-gap">
              <button type="button" class="btn-icon btn-edit-note" data-id="${n.id}" aria-label="Ubah">✏️</button>
              <button type="button" class="btn-icon btn-del-note" data-id="${n.id}" aria-label="Hapus">🗑️</button>
            </div>
          </div>
        </section>
      `).join('')}

      <button type="button" class="fab" id="fab-add-note">+ Buat Catatan</button>
    `;

    main.querySelectorAll('[data-nf]').forEach((btn) => {
      btn.onclick = () => {
        state.catatanFilter = btn.dataset.nf;
        render();
      };
    });
    main.querySelector('#fab-add-note').onclick = () => openNoteModal(null);
    const emptyBtn = main.querySelector('#btn-add-note-empty');
    if (emptyBtn) emptyBtn.onclick = () => openNoteModal(null);

    main.querySelectorAll('.note-toggle').forEach((chk) => {
      chk.onchange = async () => {
        const note = state.notes.find((x) => x.id === Number(chk.dataset.id));
        if (!note) return;
        await FarmDB.put('catatan_bebas', { ...note, sudahSelesai: !note.sudahSelesai, updatedAt: Date.now() });
        await reloadState();
        render();
      };
    });

    main.querySelectorAll('.btn-edit-note').forEach((btn) => {
      btn.onclick = () => {
        const note = state.notes.find((x) => x.id === Number(btn.dataset.id));
        if (note) openNoteModal(note);
      };
    });

    main.querySelectorAll('.btn-del-note').forEach((btn) => {
      btn.onclick = async () => {
        await FarmDB.delete('catatan_bebas', Number(btn.dataset.id));
        await reloadState();
        showToast('Catatan dihapus');
        render();
      };
    });
  }

  function openNoteModal(initial) {
    const cowOpts = ['Umum', ...state.sapi.map((s) => s.nomor)];
    const defReminder = initial?.waktuPengingat || `${addDaysIso(todayIso(), 1)}T07:00`;

    openModal(`
      <h2 class="section-title">${initial ? 'Ubah Catatan' : 'Catatan Bebas Baru'}</h2>
      <div>
        <label class="field-label" for="m-nt-title">Judul Catatan</label>
        <input id="m-nt-title" class="input" value="${escapeHtml(initial?.judul || '')}" placeholder="Misal: Suntik vitamin B kompleks" />
      </div>
      <div>
        <label class="field-label" for="m-nt-body">Detail Catatan</label>
        <textarea id="m-nt-body" class="textarea" placeholder="Tulis detail pengingat...">${escapeHtml(initial?.isi || '')}</textarea>
      </div>
      <div>
        <label class="field-label" for="m-nt-cow">Terkait Sapi</label>
        <select id="m-nt-cow" class="select">
          ${cowOpts.map((c) => `<option value="${escapeHtml(c)}" ${(initial?.sapiNomor || 'Umum') === c ? 'selected' : ''}>${c === 'Umum' ? 'Umum' : `Sapi ${escapeHtml(c)}`}</option>`).join('')}
        </select>
      </div>
      <label class="row-gap" style="font-size:14px;font-weight:700;">
        <input type="checkbox" id="m-nt-remind" ${(initial ? initial.pengingatAktif : true) ? 'checked' : ''} style="width:18px;height:18px;" />
        Aktifkan Pengingat Otomatis
      </label>
      <div id="m-nt-dt-wrap">
        <label class="field-label" for="m-nt-dt">Tanggal & Jam Pengingat</label>
        <input id="m-nt-dt" type="datetime-local" class="input" value="${escapeHtml(defReminder)}" />
      </div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="m-save">Simpan</button>
      </div>
    `, (sheet) => {
      const chk = sheet.querySelector('#m-nt-remind');
      const wrap = sheet.querySelector('#m-nt-dt-wrap');
      const syncWrap = () => wrap.classList.toggle('hidden', !chk.checked);
      syncWrap();
      chk.onchange = syncWrap;

      sheet.querySelector('#m-cancel').onclick = closeModal;
      sheet.querySelector('#m-save').onclick = async () => {
        const judul = sheet.querySelector('#m-nt-title').value.trim();
        if (!judul) {
          showToast('Judul catatan wajib diisi');
          return;
        }
        const pengingatAktif = chk.checked;
        await FarmDB.put('catatan_bebas', {
          ...(initial ? { id: initial.id } : {}),
          judul,
          isi: sheet.querySelector('#m-nt-body').value.trim(),
          sapiNomor: sheet.querySelector('#m-nt-cow').value,
          pengingatAktif,
          waktuPengingat: pengingatAktif ? sheet.querySelector('#m-nt-dt').value : null,
          sudahSelesai: initial?.sudahSelesai || false,
          createdAt: initial?.createdAt || Date.now(),
          updatedAt: Date.now()
        });
        await reloadState();
        closeModal();
        showToast(pengingatAktif ? 'Catatan dengan pengingat disimpan' : 'Catatan disimpan');
        await checkDueRemindersAutomatically();
        render();
      };
    });
  }

  function renderNotifikasi(main) {
    const alerts = collectAlerts();
    const cats = ['Semua', 'Jadwal HPL', 'Pemeriksaan Kebuntingan', 'Jadwal IB / Birahi', 'Stok Pakan & Barang', 'Catatan Pengingat'];
    const filtered = state.notifFilter === 'Semua' ? alerts : alerts.filter((a) => a.category === state.notifFilter);
    const notifPerm = 'Notification' in window ? Notification.permission : 'unsupported';

    main.innerHTML = `
      <section class="card card-tinted">
        <div class="row-between">
          <div>
            <strong>Pengingat Harian Otomatis</strong>
            <div class="muted">Cek IB, PKB, HPL, dan stok barang setiap hari.</div>
          </div>
          <input type="checkbox" id="chk-daily" ${state.settings.dailyEnabled ? 'checked' : ''} style="width:22px;height:22px;" />
        </div>
        <div class="grid-2" style="margin-top:10px;">
          <input type="time" class="input" id="in-daily-time" value="${escapeHtml(state.settings.dailyTime || '07:00')}" />
          <button type="button" class="btn btn-primary" id="btn-test-notif">
            ${notifPerm === 'granted' ? 'Cek & Tes Notif' : 'Izinkan Notifikasi'}
          </button>
        </div>
      </section>

      <div class="chips-scroll">
        ${cats.map((c) => {
          const cnt = c === 'Semua' ? alerts.length : alerts.filter((a) => a.category === c).length;
          return `<button type="button" class="chip ${state.notifFilter === c ? 'active' : ''}" data-ncat="${escapeHtml(c)}">${escapeHtml(c)} (${cnt})</button>`;
        }).join('')}
      </div>

      ${filtered.length === 0 ? `
        <section class="card" style="text-align:center;padding:24px 14px;">
          <div style="font-size:28px;">🔔</div>
          <strong>Tidak Ada Pengingat Mendesak</strong>
          <div class="muted" style="margin-top:4px;">Jadwal IB, PKB, HPL, stok pakan, dan catatan akan muncul otomatis di sini.</div>
        </section>
      ` : filtered.map((a) => renderAlertCardHtml(a)).join('')}
    `;

    main.querySelector('#chk-daily').onchange = async (e) => {
      state.settings.dailyEnabled = e.target.checked;
      await saveSettings();
      showToast(state.settings.dailyEnabled ? 'Pengingat harian diaktifkan' : 'Pengingat harian dimatikan');
    };
    main.querySelector('#in-daily-time').onchange = async (e) => {
      state.settings.dailyTime = e.target.value || '07:00';
      await saveSettings();
      showToast(`Jam pengingat harian diatur ke ${state.settings.dailyTime}`);
    };
    main.querySelector('#btn-test-notif').onclick = async () => {
      if (notifPerm !== 'granted') {
        await requestNotificationPermission();
        return;
      }
      if (alerts.length === 0) {
        await dispatchBrowserNotification(
          'Catatan Ternak Smart Farm',
          'Semua jadwal IB, PKB, HPL, stok pakan, dan catatan dalam kondisi aman hari ini.',
          'manual-test'
        );
        showToast('Notifikasi tes dikirim (semua jadwal aman)');
      } else {
        await dispatchBrowserNotification(alerts[0].title, alerts[0].message, 'manual-alert');
        showToast(`Notifikasi dikirim (${alerts.length} pengingat aktif)`);
      }
    };

    main.querySelectorAll('[data-ncat]').forEach((btn) => {
      btn.onclick = () => {
        state.notifFilter = btn.dataset.ncat;
        render();
      };
    });
    bindAlertCardClicks(main);
  }

  function renderBackup(main) {
    const lastBackupStr = state.settings.lastBackupMillis > 0
      ? new Date(state.settings.lastBackupMillis).toLocaleString('id-ID')
      : 'Belum pernah membuat file backup';

    main.innerHTML = `
      <section class="card card-tinted">
        <strong>Ringkasan Data Lokal (IndexedDB)</strong>
        <div class="muted" style="margin-top:2px;">Backup terakhir: ${escapeHtml(lastBackupStr)}</div>
        <div class="grid-3" style="margin-top:10px;">
          <div class="card" style="padding:10px;"><div class="muted">Sapi</div><strong class="mono">${state.sapi.length}</strong></div>
          <div class="card" style="padding:10px;"><div class="muted">Catatan IB</div><strong class="mono">${state.catatanIb.length}</strong></div>
          <div class="card" style="padding:10px;"><div class="muted">Stok Pakan</div><strong class="mono">${state.stok.length}</strong></div>
          <div class="card" style="padding:10px;"><div class="muted">Susu</div><strong class="mono">${state.milkLogs.length}</strong></div>
          <div class="card" style="padding:10px;"><div class="muted">Keuangan</div><strong class="mono">${state.transactions.length}</strong></div>
          <div class="card" style="padding:10px;"><div class="muted">Catatan</div><strong class="mono">${state.notes.length}</strong></div>
        </div>
      </section>

      <section class="card">
        <strong>Ekspor Backup Data (.json)</strong>
        <div class="muted" style="margin:6px 0 12px;">Unduh salinan lengkap seluruh data peternakan ke HP atau Google Drive Anda.</div>
        <button type="button" class="btn btn-primary" id="btn-export-json" style="width:100%;">⬇️ Simpan File Backup (.json)</button>
      </section>

      <section class="card">
        <strong>Pulihkan Data (Restore)</strong>
        <div class="muted" style="margin:6px 0 12px;">Pilih file backup .json yang pernah disimpan untuk mengembalikan seluruh data Anda.</div>
        <input type="file" id="in-restore-file" accept=".json,application/json" class="hidden" />
        <button type="button" class="btn btn-outline" id="btn-import-json" style="width:100%;">⬆️ Pilih File Backup (.json)</button>
      </section>
    `;

    main.querySelector('#btn-export-json').onclick = async () => {
      const payload = {
        version: 1,
        appName: 'Catatan Ternak Smart Farm',
        exportedAtMillis: Date.now(),
        sapi: state.sapi,
        catatanIb: state.catatanIb,
        kategoriBarang: state.categories,
        stokBarang: state.stok,
        catatanBebas: state.notes,
        produksiSusu: state.milkLogs,
        transaksiKeuangan: state.transactions
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_catatan_ternak_${todayIso()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      state.settings.lastBackupMillis = Date.now();
      await saveSettings();
      showToast('File backup JSON berhasil diunduh!');
      render();
    };

    const fileInput = main.querySelector('#in-restore-file');
    main.querySelector('#btn-import-json').onclick = () => fileInput.click();
    fileInput.onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || (!Array.isArray(parsed.sapi) && !Array.isArray(parsed.catatanIb))) {
          throw new Error('Format file backup tidak valid');
        }
        openModal(`
          <h2 class="section-title">Konfirmasi Pulihkan Data?</h2>
          <div class="muted">Isi backup yang ditemukan:</div>
          <ul style="margin:4px 0 8px 18px;padding:0;font-size:13px;">
            <li>Sapi: ${(parsed.sapi || []).length} ekor</li>
            <li>Catatan IB: ${(parsed.catatanIb || []).length} data</li>
            <li>Stok Pakan: ${(parsed.stokBarang || []).length} barang</li>
            <li>Produksi Susu: ${(parsed.produksiSusu || []).length} catatan</li>
            <li>Keuangan: ${(parsed.transaksiKeuangan || []).length} transaksi</li>
            <li>Catatan Bebas: ${(parsed.catatanBebas || []).length} catatan</li>
          </ul>
          <div style="font-size:12px;color:var(--danger-text);font-weight:700;">Data saat ini akan diganti dengan isi file backup ini.</div>
          <div class="row-gap" style="justify-content:flex-end;">
            <button type="button" class="btn btn-outline" id="m-cancel">Batal</button>
            <button type="button" class="btn btn-primary" id="m-confirm">Pulihkan Sekarang</button>
          </div>
        `, (sheet) => {
          sheet.querySelector('#m-cancel').onclick = closeModal;
          sheet.querySelector('#m-confirm').onclick = async () => {
            await FarmDB.restoreAll(parsed);
            await reloadState();
            closeModal();
            showToast('Data backup berhasil dipulihkan!');
            render();
          };
        });
      } catch (err) {
        showToast(`Gagal membaca backup: ${err.message || 'File tidak valid'}`);
      } finally {
        fileInput.value = '';
      }
    };
  }

  // --- Bootstrap ---
  async function init() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        state.swRegistration = reg;
      }).catch(() => {});
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      if (state.route === 'beranda') render();
    });

    window.addEventListener('appinstalled', () => {
      state.deferredInstallPrompt = null;
      showToast('Catatan Ternak Smart Farm terpasang di Layar Utama!');
      render();
    });

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.onclick = () => navigate(btn.dataset.tab);
    });

    await FarmDB.ensureSeeded();
    await reloadState();
    render();
    await checkDueRemindersAutomatically();

    setInterval(checkDueRemindersAutomatically, 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkDueRemindersAutomatically();
      }
    });
  }

  init();
})();
