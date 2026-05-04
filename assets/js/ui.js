import { APP_DATA } from './data.js';
import { State, OfflineDB } from './storage.js';
import { Actions } from './app.js';

export const DOM = {
    tableSelector: document.getElementById('tableSelector'),
    contentContainer: document.getElementById('contentContainer'),
    contentArea: document.getElementById('contentArea'),
    loadingState: document.getElementById('loadingState'),
    errorState: document.getElementById('errorState'),
    errorMessage: document.getElementById('errorMessage'),
    pageIndicator: document.getElementById('pageIndicator'),
    itemCount: document.getElementById('itemCount'),
    sidebarList: document.getElementById('sidebarList'),
    sidebarSearch: document.getElementById('sidebarSearch'),
    sidebar: document.getElementById('sidebar'),
    sidebarOverlay: document.getElementById('sidebarOverlay'),
    sidebarToggles: document.querySelectorAll('.sidebar-toggle'),
    floatingRestore: document.getElementById('floatingRestore'),
    fontSizeSelect: document.getElementById('fontSizeSelect'),
    themeSelect: document.getElementById('themeSelect'),
    textColorSelect: document.getElementById('textColorSelect'),
    toolsToggleBtn: document.getElementById('toolsToggleBtn'),
    topBarLeft: document.getElementById('topBarLeft'),
    sidebarTitle: document.getElementById('sidebarTitle'),
    downloadBtn: document.getElementById('downloadCurrentBookBtn'),
    downloadStatus: document.getElementById('download-status'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    installBtn: document.getElementById('installBtn')
};

export const Utils = {
    isQuranicTable() {
        return State.currentTable === 'nemoneh' || State.currentTable === 'almizan';
    },

    standardizePersianText(text) {
        if (typeof text !== 'string' || !text) return text || '';
        return text.replace(/ي|ى/g, 'ی')
                   .replace(/ك/g, 'ک')
                   .replace(/\u200F|\u200E/g, '')
                   .replace(/(^|\s)می\s+/g, '$1می\u200C');
    },

    toggleZenMode() {
        document.body.classList.toggle('zen-mode');
        if (document.body.classList.contains('zen-mode')) this.closeSidebarMobile();
    },

    openSidebarMobile() {
        if(DOM.sidebar) DOM.sidebar.classList.add('open');
        if(DOM.sidebarOverlay) DOM.sidebarOverlay.classList.add('show');
    },

    closeSidebarMobile() {
        if(DOM.sidebar) DOM.sidebar.classList.remove('open');
        if(DOM.sidebarOverlay) DOM.sidebarOverlay.classList.remove('show');
    },

    toggleFullScreen() {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            const docElm = document.documentElement;
            if (docElm.requestFullscreen) docElm.requestFullscreen();
            else if (docElm.webkitRequestFullscreen) docElm.webkitRequestFullscreen();
        } else {
            if (document.exitFullscreen) document.exitFullscreen();
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        }
    },

    updateFullscreenUI() {
        if(!DOM.fullscreenBtn) return;
        if (document.fullscreenElement || document.webkitFullscreenElement) {
            DOM.fullscreenBtn.innerHTML = '🗗';
        } else {
            DOM.fullscreenBtn.innerHTML = '⛶';
        }
    }
};

export const UI = {
    buildSidebar(filter = '') {
        if(!DOM.sidebarList) return;
        DOM.sidebarList.innerHTML = '';
        const lowerFilter = filter.trim().toLowerCase();

        if (Utils.isQuranicTable()) {
            for (let i = 1; i <= 114; i++) {
                const title = `سوره ${APP_DATA.surahNames[i-1]}`;
                if (lowerFilter && !title.includes(lowerFilter)) continue;
                const item = document.createElement('div');
                item.className = 'sidebar-item' + ((i - 1) === State.currentIndex ? ' active' : '');
                item.innerHTML = `<span class="item-number">${i}</span><span class="item-title">${title}</span>`;
                item.onclick = () => { Actions.goToIndex(i - 1); if (window.innerWidth <= 900) Utils.closeSidebarMobile(); };
                DOM.sidebarList.appendChild(item);
            }
        } else {
            State.allData.forEach((itemData, index) => {
                const title = itemData.section;
                if (lowerFilter && !title.toLowerCase().includes(lowerFilter)) return;
                const item = document.createElement('div');
                item.className = 'sidebar-item' + (index === State.currentIndex ? ' active' : '');
                item.innerHTML = `<span class="item-number">${index + 1}</span><span class="item-title">${title}</span>`;
                item.onclick = () => { Actions.goToIndex(index); if (window.innerWidth <= 900) Utils.closeSidebarMobile(); };
                DOM.sidebarList.appendChild(item);
            });
        }
    },

    updateSidebarActive() {
        if(!DOM.sidebarList) return;
        const allItems = DOM.sidebarList.querySelectorAll('.sidebar-item');
        allItems.forEach(item => {
            item.classList.remove('active');
            const numEl = item.querySelector('.item-number');
            if (numEl && parseInt(numEl.textContent.trim()) === (State.currentIndex + 1)) {
                item.classList.add('active');
                item.scrollIntoView({ block: 'nearest' });
            }
        });
    },

    async updateDownloadUI() {
        const downloadBtn = document.getElementById('downloadCurrentBookBtn');
        const downloadStatus = document.getElementById('download-status');
        const downloadTitle = document.querySelector('#offline-manager h4');

        if (!downloadBtn || !downloadStatus || !downloadTitle || State.allData.length === 0) return;

        try {
            const keys = await OfflineDB.getAllPrimaryKeys(State.currentTable);
            const downloadedCount = keys.length;
            const total = State.allData.length;

            if (downloadedCount >= total && total > 0) {
                downloadTitle.style.display = 'none';
                downloadBtn.style.display = 'none';
                downloadStatus.style.display = 'none';
            } else {
                downloadTitle.style.display = 'block';
                downloadBtn.style.display = 'block';
                downloadStatus.style.display = 'block';
                downloadBtn.disabled = false;
                downloadStatus.innerText = downloadedCount === 0 ? "" : `دریافت شده: ${downloadedCount} از ${total}`;
            }
        } catch (e) { console.error(e); }
    },

    async renderPage() {
        DOM.contentContainer.innerHTML = '';
        if (Utils.isQuranicTable()) await this.renderQuranicContent();
        else await this.renderNormalContent();

        DOM.contentContainer.style.display = 'block';
        DOM.loadingState.style.display = 'none';
        DOM.errorState.style.display = 'none';
        localStorage.setItem(`lastPageIndex_${State.currentTable}`, State.currentIndex);
        this.updateSidebarActive();
        if (!Utils.isQuranicTable() && DOM.contentArea) DOM.contentArea.scrollTop = 0;
    },

    async renderQuranicContent() {
        const targetSurah = String(State.currentIndex + 1).padStart(3, '0');
        let surahAyahs = State.allData.filter(item => item.section && item.section.startsWith(targetSurah));
        surahAyahs.sort((a, b) => a.section.localeCompare(b.section));

        const baseIndicatorText = `سوره <strong>${APP_DATA.surahNames[State.currentIndex]}</strong>`;
        if(DOM.pageIndicator) DOM.pageIndicator.innerHTML = baseIndicatorText;

        if (surahAyahs.length === 0) {
            DOM.contentContainer.innerHTML = '<p style="text-align:center; padding: 20px;">محتوایی یافت نشد.</p>';
            return;
        }

        surahAyahs.forEach((item, index) => {
            const startAyah = parseInt(item.section.substring(3, 6));
            const headerTitle = `بخش ${index + 1} (آیه ${startAyah}...)`;

            const headerObj = document.createElement('h1');
            headerObj.textContent = headerTitle;
            headerObj.className = 'quranic-header';

            const wrapper = document.createElement('div');
            wrapper.className = 'accordion-content';
            wrapper.style.display = 'none';

            DOM.contentContainer.appendChild(headerObj);
            DOM.contentContainer.appendChild(wrapper);

            headerObj.onclick = async () => {
                const isOpen = wrapper.style.display === 'block';
                DOM.contentContainer.querySelectorAll('.accordion-content').forEach(c => c.style.display = 'none');
                DOM.contentContainer.querySelectorAll('.quranic-header').forEach(el => el.classList.remove('active-h1'));

                if (!isOpen) {
                    wrapper.style.display = 'block';
                    headerObj.classList.add('active-h1');
                    if (!wrapper.dataset.loaded) {
                        wrapper.innerHTML = 'در حال بارگذاری...';

                        const offlineRecord = await OfflineDB.getBySection(State.currentTable, item.section);
                        let content = offlineRecord ? offlineRecord.content : null;

                        wrapper.innerHTML = Utils.standardizePersianText(
                            content || 'محتوا در دسترس نیست (لطفاً کتاب را دانلود کنید)'
                        );
                        wrapper.dataset.loaded = "true";
                    }
                }
            };
        });
    },

    async renderNormalContent() {
        if (State.allData.length === 0) return;
        const currentItem = State.allData[State.currentIndex];
        if(DOM.pageIndicator) DOM.pageIndicator.innerHTML = `بخش: <strong>${currentItem.section}</strong>`;

        DOM.contentContainer.innerHTML = '<p style="text-align:center; padding:20px;">در حال بارگذاری...</p>';

        const offlineRecord = await OfflineDB.get(State.currentTable, currentItem.id);
        let finalContent = offlineRecord ? offlineRecord.content : null;

        DOM.contentContainer.innerHTML = Utils.standardizePersianText(
            finalContent || 'محتوا در دسترس نیست (لطفاً کتاب را دانلود کنید).'
        );

        const h1Elements = DOM.contentContainer.querySelectorAll('h1');
        h1Elements.forEach((h1) => {
            const wrapper = document.createElement('div');
            wrapper.className = 'accordion-content';
            let sibling = h1.nextSibling;
            while (sibling && sibling.nodeName !== 'H1') {
                const next = sibling.nextSibling;
                wrapper.appendChild(sibling);
                sibling = next;
            }
            h1.parentNode.insertBefore(wrapper, h1.nextSibling);
            h1.onclick = () => {
                const isOpen = wrapper.style.display === 'block';
                DOM.contentContainer.querySelectorAll('.accordion-content').forEach(c => c.style.display = 'none');
                if (!isOpen) wrapper.style.display = 'block';
            };
        });
    }
};
