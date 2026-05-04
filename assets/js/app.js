// app.js
const APP_VERSION = '1.0.0';

import { APP_DATA } from './data.js';
import { State, OfflineDB, VersionControl } from './storage.js'; // API حذف شد
import { initPWA } from './pwa.js';
import { DOM, Utils, UI } from './ui.js';

const VERSIONS_API_URL = './assets/js/versions.json';   // تغییر به فایل استاتیک

// ==========================================
// VERSION CONTROL & UPDATES (بدون تغییر منطق)
// ==========================================
let serverVersionsCache = null;

async function checkDatabaseVersions(showModal = false) {
    if (!navigator.onLine) {
        if (showModal) alert('شما آفلاین هستید. امکان بررسی بروزرسانی وجود ندارد.');
        return;
    }

    try {
        const response = await fetch(VERSIONS_API_URL, { cache: 'no-cache' });
        if (!response.ok) throw new Error('Network response was not ok');

        const responseData = await response.json();

        // با فایل استاتیک، خاصیت error وجود ندارد؛ اما برای اطمینان چک می‌کنیم
        if (!responseData.success || !responseData.versions) throw new Error('Invalid data');

        serverVersionsCache = responseData.versions;
        const localVersions = VersionControl.getLocalVersions();
        const updatesNeeded = compareVersions(localVersions, serverVersionsCache);

        const updateBtn = document.getElementById('checkForUpdatesBtn');
        if (updateBtn) {
            if (updatesNeeded.length > 0) {
                updateBtn.style.background = '#e91e63';
                updateBtn.innerText = `🔄 بروزرسانی‌ها (${updatesNeeded.length})`;
            } else {
                updateBtn.style.background = '#4CAF50';
                updateBtn.innerText = `✅ سیستم بروز است`;
            }
        }

        if (showModal) renderUpdateModal(updatesNeeded);

    } catch (error) {
        console.error("خطا در بررسی بروزرسانی:", error);
        if (showModal) alert("خطا در ارتباط با سرور برای بررسی بروزرسانی.");
    }
}


function compareVersions(local, server) {
    const updates = [];

    const localAppVer = local.app || "0";
    if (server.app && server.app !== localAppVer) {
        updates.push({ type: 'app', name: 'هسته اپلیکیشن', oldVer: localAppVer, newVer: server.app });
    }

    for (const [tableName, serverVer] of Object.entries(server.tables)) {
        const localVer = local.tables && local.tables[tableName] ? local.tables[tableName] : "0";
        if (serverVer !== localVer) {
            updates.push({
                type: 'table',
                id: tableName,
                name: APP_DATA.tableNamesMap[tableName] || tableName,
                oldVer: localVer,
                newVer: serverVer
            });
        }
    }
    return updates;
}

function renderUpdateModal(updates) {
    const modal = document.getElementById('updateModal');
    const listContainer = document.getElementById('updateItemsList');
    listContainer.innerHTML = '';

    if (updates.length === 0) {
        listContainer.innerHTML = '<p style="text-align:center; color:#4CAF50;">🎉 همه چیز بروز است!</p>';
    } else {
        updates.forEach(item => {
            const div = document.createElement('div');
            div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid #eee;';

            const info = document.createElement('div');
            info.innerHTML = `<strong>${item.name}</strong><br><span style="font-size:12px; color:#666;">نسخه جدید: ${item.newVer}</span>`;

            const btn = document.createElement('button');
            btn.innerText = 'بروزرسانی';
            btn.style.cssText = 'padding:5px 10px; background:#2196F3; color:white; border:none; border-radius:3px; cursor:pointer;';

            btn.onclick = () => executeUpdate(item, btn);

            div.appendChild(info);
            div.appendChild(btn);
            listContainer.appendChild(div);
        });
    }
    modal.style.display = 'flex';
}

async function executeUpdate(item, btnElement) {
    btnElement.disabled = true;
    btnElement.innerText = 'در حال انجام...';

    try {
        if (item.type === 'app') {
            if ('caches' in window) {
                const cacheNames = await caches.keys();
                await Promise.all(cacheNames.map(name => caches.delete(name)));
            }
            // ورژن اپ فقط اینجا ست میشه، نه در initApp
            VersionControl.setAppVersion(item.newVer);
            alert('اپلیکیشن بروز شد. صفحه دوباره بارگذاری می‌شود.');
            window.location.reload(true);
        }
        else if (item.type === 'table') {
            // پاک کردن دیتای قدیمی
            await OfflineDB.clearTableData(item.id);
            // پاک کردن کش TOC قدیمی تا loadData مجبور بشه از سرور بگیره
            localStorage.removeItem(`offline_toc_${item.id}`);

            State.currentTable = item.id;
            // استفاده از skipAutoDownload = true تا دوباره دانلود نشود
            await Actions.loadData(item.id, true);
            await Actions.downloadCurrentBook();

            VersionControl.setTableVersion(item.id, item.newVer);

            btnElement.innerText = '✅ انجام شد';
            btnElement.style.background = '#4CAF50';
        }
    } catch (error) {
        console.error("Update failed:", error);
        btnElement.innerText = '❌ خطا';
        btnElement.style.background = 'red';
        btnElement.disabled = false;
    }
}

// ==========================================
// ACTIONS & LOGIC CONTROLLER
// ==========================================
export const Actions = {
    setTheme(theme) { /* بدون تغییر */ },

    goToIndex(index) {
        const maxIndex = Utils.isQuranicTable() ? 114 : State.allData.length;
        if (index < 0 || index >= maxIndex) return;
        State.currentIndex = index;
        UI.renderPage();
    },

    goNext() {
        const maxIndex = Utils.isQuranicTable() ? 114 : State.allData.length;
        if (State.currentIndex < maxIndex - 1) this.goToIndex(State.currentIndex + 1);
    },

    goPrev() {
        if (State.currentIndex > 0) this.goToIndex(State.currentIndex - 1);
    },

    async loadData(tableName, skipAutoDownload = false) {   // پارامتر جدید
        DOM.loadingState.style.display = 'flex';
        DOM.contentContainer.style.display = 'none';
        if (DOM.sidebarList) DOM.sidebarList.innerHTML = '';

        try {
            let responseData = [];
            let fetchedFromServer = false;

            if (navigator.onLine) {
                try {
                    // دریافت فایل TOC برای این کتاب
                    const tocUrl = `./data/toc_${tableName}.json`;
                    const response = await fetch(tocUrl, { cache: 'no-cache' });

                    if (response.ok) {
                        responseData = await response.json();
                        if (Array.isArray(responseData) && responseData.length > 0) {
                            fetchedFromServer = true;
                            localStorage.setItem(`offline_toc_${tableName}`, JSON.stringify(responseData));
                        }
                    }
                } catch (e) {
                    console.warn('Fetch TOC failed, falling back to cache:', e.message);
                }
            }

            if (!fetchedFromServer) {
                const cachedTOC = localStorage.getItem(`offline_toc_${tableName}`);
                if (cachedTOC) {
                    responseData = JSON.parse(cachedTOC);
                } else {
                    throw new Error('شما آفلاین هستید و فهرست این کتاب ذخیره نشده است.');
                }
            }

            State.allData = responseData;
            State.currentTable = tableName;

            if (State.allData.length === 0) throw new Error('فهرست کتاب خالی است');

            if (DOM.itemCount) DOM.itemCount.textContent = Utils.isQuranicTable()
                ? `114 سوره`
                : `${State.allData.length} قسمت`;

            const savedIndex = localStorage.getItem(`lastPageIndex_${State.currentTable}`);
            State.currentIndex = 0;
            if (savedIndex !== null) {
                const parsed = parseInt(savedIndex);
                const maxIndex = Utils.isQuranicTable() ? 114 : State.allData.length;
                if (parsed >= 0 && parsed < maxIndex) State.currentIndex = parsed;
            }

            UI.buildSidebar();

            // ----- شروع بخش جدید: دانلود خودکار در صورت نیاز -----
            let needAutoDownload = false;

            if (!skipAutoDownload && navigator.onLine && State.allData.length > 0) {
                if (!Utils.isQuranicTable()) {
                    const currentItem = State.allData[State.currentIndex];
                    if (currentItem) {
                        const offlineRecord = await OfflineDB.get(State.currentTable, currentItem.id);
                        needAutoDownload = !offlineRecord;
                    }
                } else {
                    // برای جداول قرآنی، اگر هیچ کلیدی ذخیره نشده باشد نیاز به دانلود دارد
                    const keys = await OfflineDB.getAllPrimaryKeys(State.currentTable);
                    needAutoDownload = keys.length < State.allData.length;
                }
            }

            if (needAutoDownload && !State.isDownloading) {
                const loadingSpan = DOM.loadingState.querySelector('span');
                if (loadingSpan) loadingSpan.textContent = 'در حال دانلود کتاب برای مطالعه آفلاین...';
                await Actions.downloadCurrentBook();
            } else {
                await UI.renderPage();
                await UI.updateDownloadUI();
            }
            // ----- پایان بخش جدید -----

        } catch (err) {
            DOM.loadingState.style.display = 'none';
            DOM.errorState.style.display = 'block';
            if (DOM.errorMessage) DOM.errorMessage.textContent = err.message;
            console.error('Error loading data:', err);
        }
    },

    async downloadCurrentBook() {
        if (!DOM.downloadBtn || !DOM.downloadStatus) return;

        if (!navigator.onLine) {
            DOM.downloadStatus.style.color = 'red';
            DOM.downloadStatus.innerText = '⚠️ شما آفلاین هستید. دانلود امکان‌پذیر نیست.';
            return;
        }

        if (State.isDownloading) return; // جلوگیری از دانلود همزمان

        const downloadTable = State.currentTable; // ذخیره نام جدولی که دانلود می‌شود
        State.isDownloading = true;
        DOM.downloadBtn.disabled = true;
        DOM.downloadStatus.style.color = '#555';
        DOM.downloadStatus.innerText = "در حال دریافت اطلاعات...";

        try {
            await OfflineDB.ensureObjectStore(downloadTable);

            const bookUrl = `./data/${downloadTable}.json`;
            const response = await fetch(bookUrl);
            if (!response.ok) throw new Error('خطا در دریافت فایل کتاب');

            const allEntries = await response.json();

            // پاک کردن داده‌های قبلی و ذخیره همه رکوردها
            await OfflineDB.clearTableData(downloadTable);
            await OfflineDB.saveBatch(downloadTable, allEntries);

            // برای جداول قرآنی، همه سکشن‌ها را به عنوان دریافت‌شده علامت بزنیم
            if (Utils.isQuranicTable()) {
                const uniqueSections = [...new Set(allEntries.map(item => item.section))];
                for (const sec of uniqueSections) {
                    await OfflineDB.markSectionAsDownloaded(downloadTable, sec);
                }
            }

            // ذخیره ورژن جدید در صورت وجود
            if (serverVersionsCache && serverVersionsCache.tables[downloadTable]) {
                VersionControl.setTableVersion(downloadTable, serverVersionsCache.tables[downloadTable]);
            }

            // فقط اگر کاربر هنوز همان کتاب را باز نگه داشته است، صفحه را رفرش می‌کنیم
            if (State.currentTable === downloadTable && State.allData.length > 0) {
                await UI.renderPage();
            }

            DOM.downloadStatus.innerText = "✅ دانلود کامل شد. اکنون می‌توانید آفلاین مطالعه کنید.";
            if (State.currentTable === downloadTable) {
                await UI.updateDownloadUI();
            }

        } catch (e) {
            console.error("Download Error:", e);
            DOM.downloadStatus.style.color = 'red';
            DOM.downloadStatus.innerText = "❌ خطا در دانلود";
        } finally {
            // فقط اگر کتاب تغییر نکرده دکمه را فعال کنیم
            if (State.currentTable === downloadTable) {
                DOM.downloadBtn.disabled = false;
            }
            State.isDownloading = false;
        }
    },
};

// ==========================================
// EVENT LISTENERS SETUP (بدون تغییر)
// ==========================================
// ==========================================
// EVENT LISTENERS SETUP
// ==========================================
function initEventListeners() {
    if (DOM.toolsToggleBtn) {
        DOM.toolsToggleBtn.addEventListener('click', () => {
            if (DOM.topBarLeft) DOM.topBarLeft.classList.toggle('show');
            document.body.classList.toggle('tools-expanded');
        });
    }

    if (DOM.sidebarToggles) {
        DOM.sidebarToggles.forEach(btn => {
            btn.addEventListener('click', () => {
                if (window.innerWidth > 900) Utils.toggleZenMode();
                else { DOM.sidebar.classList.contains('open') ? Utils.closeSidebarMobile() : Utils.openSidebarMobile(); }
            });
        });
    }

    if (DOM.floatingRestore) DOM.floatingRestore.addEventListener('click', () => document.body.classList.remove('zen-mode'));

    if (DOM.sidebarOverlay) {
        ['click', 'touchstart'].forEach(eventType => {
            DOM.sidebarOverlay.addEventListener(eventType, (e) => {
                if (eventType === 'touchstart') e.preventDefault();
                Utils.closeSidebarMobile();
            }, { passive: false });
        });
    }

    if (DOM.contentArea) {
        ['click', 'touchstart'].forEach(eventType => {
            DOM.contentArea.addEventListener(eventType, () => {
                if (window.innerWidth <= 900 && DOM.sidebar && DOM.sidebar.classList.contains('open')) Utils.closeSidebarMobile();
            }, { passive: true });
        });
    }

    if (DOM.sidebarSearch) DOM.sidebarSearch.addEventListener('input', (e) => UI.buildSidebar(e.target.value));

    if (DOM.downloadBtn) DOM.downloadBtn.addEventListener('click', () => Actions.downloadCurrentBook());

    if (DOM.fullscreenBtn) DOM.fullscreenBtn.addEventListener('click', Utils.toggleFullScreen);
    document.addEventListener('fullscreenchange', Utils.updateFullscreenUI);
    document.addEventListener('webkitfullscreenchange', Utils.updateFullscreenUI);

    document.addEventListener('keydown', (e) => {
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        if (e.key === 'ArrowLeft') { e.preventDefault(); Actions.goNext(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); Actions.goPrev(); }
        else if (e.key === 'Escape') document.body.classList.remove('zen-mode');
    });

    if (DOM.tableSelector) {
        DOM.tableSelector.addEventListener('change', async (e) => {
            const newTable = e.target.value;
            if (newTable !== State.currentTable) {
                State.currentTable = newTable;
                if (DOM.sidebarTitle) DOM.sidebarTitle.textContent = APP_DATA.tableNamesMap[State.currentTable] || State.currentTable;
                localStorage.setItem('selectedTable', State.currentTable);
                await Actions.loadData(State.currentTable);
            }
        });
    }

    if (DOM.fontSizeSelect) {
        for (let i = 12; i <= 28; i++) {
            const opt = document.createElement('option');
            opt.value = i;
            opt.textContent = `اندازه فونت: ${i}`;
            DOM.fontSizeSelect.appendChild(opt);
        }
        DOM.fontSizeSelect.addEventListener('change', (e) => {
            State.fontSize = parseInt(e.target.value);
            DOM.contentContainer.style.fontSize = State.fontSize + 'px';
            localStorage.setItem('fontSize', State.fontSize);
        });
    }

    if (DOM.themeSelect) DOM.themeSelect.addEventListener('change', (e) => Actions.setTheme(e.target.value));

    if (DOM.textColorSelect) {
        DOM.textColorSelect.addEventListener('change', (e) => {
            const color = e.target.value;
            DOM.contentContainer.style.color = color === 'default' ? '' : color;
            localStorage.setItem('textColor', color);
        });
    }

    const updateBtn = document.getElementById('checkForUpdatesBtn');
    if (updateBtn) {
        updateBtn.addEventListener('click', () => {
            checkDatabaseVersions(true);
        });
    }

    const closeUpdateModal = document.getElementById('closeUpdateModal');
    if (closeUpdateModal) {
        closeUpdateModal.addEventListener('click', () => {
            document.getElementById('updateModal').style.display = 'none';
        });
    }
}

// ==========================================
// INITIALIZATION (تغییر: دریافت لیست جداول از فایل استاتیک)
// ==========================================
async function initApp() {
    initEventListeners();

    if (navigator.onLine) {
        checkDatabaseVersions();
    }

    if (typeof initPWA === 'function') {
        initPWA(DOM.installBtn);
    }

    // Load Settings (بدون تغییر)
    const savedTheme = localStorage.getItem('selectedTheme');
    if (savedTheme) Actions.setTheme(savedTheme);

    const savedFontSize = localStorage.getItem('fontSize');
    if (savedFontSize) {
        State.fontSize = parseInt(savedFontSize);
        if (DOM.contentContainer) DOM.contentContainer.style.fontSize = State.fontSize + 'px';
        if (DOM.fontSizeSelect) DOM.fontSizeSelect.value = State.fontSize;
    } else {
        if (DOM.fontSizeSelect) DOM.fontSizeSelect.value = 17;
    }

    const savedTextColor = localStorage.getItem('textColor');
    if (savedTextColor) {
        if (DOM.textColorSelect) DOM.textColorSelect.value = savedTextColor;
        if (savedTextColor !== 'default' && DOM.contentContainer) {
            DOM.contentContainer.style.color = savedTextColor;
        }
    }

    // بارگذاری لیست کتاب‌ها
    try {
        let rawTables = [];

        if (navigator.onLine) {
            try {
                const resp = await fetch('./data/tables.json', { cache: 'no-cache' });
                if (resp.ok) {
                    const tableList = await resp.json(); // ["almizan","nemoneh",...]
                    rawTables = tableList.map(name => ({ name }));
                    localStorage.setItem('offline_tables_list', JSON.stringify(rawTables));
                }
            } catch (e) {
                console.warn('Failed to fetch tables.json:', e.message);
            }
        }

        if (rawTables.length === 0) {
            const cachedTables = localStorage.getItem('offline_tables_list');
            if (cachedTables) {
                rawTables = JSON.parse(cachedTables);
            } else {
                throw new Error("شما آفلاین هستید و لیست کتاب‌ها هنوز دریافت نشده است.");
            }
        }

        const tables = rawTables.map(t => ({ id: t.name, name: APP_DATA.tableNamesMap[t.name] || t.name }));
        const validTableIds = tables.map(t => t.id);

        if (DOM.tableSelector) {
            DOM.tableSelector.innerHTML = '';
            tables.forEach(tbl => {
                const opt = document.createElement('option');
                opt.value = tbl.id;
                opt.textContent = tbl.name;
                DOM.tableSelector.appendChild(opt);
            });
            DOM.tableSelector.style.display = 'inline-block';
        }

        const savedTable = localStorage.getItem('selectedTable');
        if (savedTable && validTableIds.includes(savedTable)) State.currentTable = savedTable;
        else State.currentTable = validTableIds[0];

        if (DOM.tableSelector) DOM.tableSelector.value = State.currentTable;
        if (DOM.sidebarTitle) DOM.sidebarTitle.textContent = APP_DATA.tableNamesMap[State.currentTable] || State.currentTable;

        await Actions.loadData(State.currentTable);   // دانلود خودکار اینجا اتفاق می‌افتد

    } catch (err) {
        if (DOM.loadingState) DOM.loadingState.style.display = 'none';
        if (DOM.errorState) DOM.errorState.style.display = 'block';
        if (DOM.errorMessage) DOM.errorMessage.textContent = err.message;
        console.error('Initialization error:', err);
    }
}

// Start Application
initApp();