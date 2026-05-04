// pwa.js
export function initPWA(installBtnElement) {
    if ('serviceWorker' in navigator) {
        // مستقیم رجیستر کن، منتظر load نمون
        navigator.serviceWorker.register('./sw.js', { scope: './' })
            .then(reg => console.log('SW registered, scope:', reg.scope))
            .catch(err => console.error('SW registration failed:', err));
    }

    let deferredPrompt;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        if(installBtnElement) installBtnElement.style.display = 'inline-block';
    });

    if(installBtnElement) {
        installBtnElement.addEventListener('click', async () => {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            await deferredPrompt.userChoice;
            deferredPrompt = null;
            installBtnElement.style.display = 'none';
        });
    }

    window.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        if(installBtnElement) installBtnElement.style.display = 'none';
    });
}
