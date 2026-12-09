(function () {
    'use strict';

    function initializeHome() {
        const snapshot = window.__latestPlainSave;
        if (!snapshot) return;
        const stored = saveShareStore(snapshot.data, {
            version: '明文',
            platform: snapshot.platform || '',
            channel: '',
            format: 'plain-json',
        });
        if (!stored) {
            const message = document.getElementById('homeImportMessage');
            message.hidden = false;
            message.textContent = '当前存档无法载入模拟器，请重新选择存档。';
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeHome, { once: true });
    } else {
        initializeHome();
    }
    setTimeout(function () {
        if (typeof prewarmSql === 'function') prewarmSql();
    }, 200);
})();
