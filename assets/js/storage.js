// storage.js
// ==========================================
// 1. STATE MANAGEMENT
// ==========================================
export const State = {
    currentTable: '',
    currentIndex: 0,
    allData: [],
    fontSize: 17,
    currentTheme: 'light',
    isDownloading: false   // جدید: برای جلوگیری از دانلود همزمان
};

// ==========================================
// 2. VERSION CONTROL (بدون تغییر)
// ==========================================
export const VersionControl = {
    getLocalVersions() {
        const versions = localStorage.getItem('app_versions');
        return versions ? JSON.parse(versions) : { app: "0", tables: {} };
    },

    setAppVersion(ver) {
        const versions = this.getLocalVersions();
        versions.app = ver;
        localStorage.setItem('app_versions', JSON.stringify(versions));
    },

    setTableVersion(tableName, ver) {
        const versions = this.getLocalVersions();
        if (!versions.tables) versions.tables = {};
        versions.tables[tableName] = ver;
        localStorage.setItem('app_versions', JSON.stringify(versions));
    }
};

// ==========================================
// 3. OFFLINE DATABASE (IndexedDB) - بدون تغییر
// ==========================================
const DB_NAME = 'OfflineContentDB';

export const OfflineDB = {
    db: null,
    META_STORE: '_DownloadMeta_',

    async openDB() {
        if (this.db) return this.db;
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME);
            request.onerror = () => reject("IndexedDB error");
            request.onsuccess = (e) => {
                this.db = e.target.result;
                resolve(this.db);
            };
        });
    },

    async ensureObjectStore(tableName) {
        const db = await this.openDB();
        if (db.objectStoreNames.contains(tableName) && db.objectStoreNames.contains(this.META_STORE)) return;

        const version = db.version + 1;
        db.close();
        this.db = null;

        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, version);
            request.onupgradeneeded = (e) => {
                const upgradeDb = e.target.result;
                if (!upgradeDb.objectStoreNames.contains(tableName)) {
                    const store = upgradeDb.createObjectStore(tableName, { keyPath: 'id' });
                    store.createIndex('section_idx', 'section', { unique: false });
                }
                if (!upgradeDb.objectStoreNames.contains(this.META_STORE)) {
                    upgradeDb.createObjectStore(this.META_STORE, { keyPath: 'key' });
                }
            };
            request.onsuccess = (e) => {
                this.db = e.target.result;
                resolve();
            };
            request.onerror = () => reject("Upgrade failed");
        });
    },

    async save(tableName, id, section, content) {
        await this.ensureObjectStore(tableName);
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([tableName], 'readwrite');
            const store = tx.objectStore(tableName);
            const request = store.put({ id, section, content });
            request.onsuccess = () => resolve();
            request.onerror = () => reject();
        });
    },

    async saveBatch(tableName, items) {
        await this.ensureObjectStore(tableName);
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([tableName], 'readwrite');
            const store = tx.objectStore(tableName);
            items.forEach(item => store.put(item));
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject();
        });
    },

    async get(tableName, id) {
        const db = await this.openDB();
        if (!db.objectStoreNames.contains(tableName)) return null;
        return new Promise((resolve) => {
            const tx = db.transaction([tableName], 'readonly');
            const store = tx.objectStore(tableName);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
        });
    },

    async getBySection(tableName, sectionValue) {
        const db = await this.openDB();
        if (!db.objectStoreNames.contains(tableName)) return null;
        return new Promise((resolve) => {
            const tx = db.transaction([tableName], 'readonly');
            const store = tx.objectStore(tableName);
            const index = store.index('section_idx');
            const request = index.get(sectionValue);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
        });
    },

    async markSectionAsDownloaded(tableName, sectionName) {
        await this.ensureObjectStore(tableName);
        return new Promise((resolve) => {
            const tx = this.db.transaction([this.META_STORE], 'readwrite');
            const store = tx.objectStore(this.META_STORE);
            store.put({ key: `${tableName}___${sectionName}`, downloaded: true });
            tx.oncomplete = () => resolve();
        });
    },

    async isSectionFullyDownloaded(tableName, sectionName) {
        const db = await this.openDB();
        if (!db.objectStoreNames.contains(this.META_STORE)) return false;
        return new Promise((resolve) => {
            const tx = db.transaction([this.META_STORE], 'readonly');
            const store = tx.objectStore(this.META_STORE);
            const request = store.get(`${tableName}___${sectionName}`);
            request.onsuccess = () => resolve(!!request.result);
            request.onerror = () => resolve(false);
        });
    },

    async getAllPrimaryKeys(tableName) {
        const db = await this.openDB();
        if (!db.objectStoreNames.contains(tableName)) return [];
        return new Promise((resolve) => {
            const tx = db.transaction([tableName], 'readonly');
            const store = tx.objectStore(tableName);
            const request = store.getAllKeys();
            request.onsuccess = () => resolve(request.result);
        });
    },

    async clearTableData(tableName) {
        const db = await this.openDB();
        if (!db.objectStoreNames.contains(tableName)) return;
        return new Promise((resolve) => {
            const tx = this.db.transaction([tableName], 'readwrite');
            const store = tx.objectStore(tableName);
            store.clear().onsuccess = () => resolve();
        });
    }
};