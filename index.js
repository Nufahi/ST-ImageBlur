(function () {
    'use strict';

    const MODULE_NAME = 'ST-ImageBlur';
    const SETTINGS_KEY = 'stImageBlur';
    const IMAGE_SELECTOR = '#chat .mes .mes_text img[data-iig-instruction]';
    const BUTTON_CLASS = 'stib-visibility-button';
    const LOG = '[Image Blur]';

    if (window.__stImageBlurDispose) window.__stImageBlurDispose();

    const context = () => window.SillyTavern?.getContext?.();
    const defaults = {
        enabled: true,
        blur: 28,
        dim: 45,
        hidden: {},
    };

    let observer = null;
    let i18n = {};
    const eventBindings = [];

    function settings() {
        const ctx = context();
        if (!ctx?.extensionSettings) return defaults;
        if (!ctx.extensionSettings[SETTINGS_KEY]) {
            ctx.extensionSettings[SETTINGS_KEY] = structuredClone(defaults);
        }
        const value = ctx.extensionSettings[SETTINGS_KEY];
        if (typeof value.enabled !== 'boolean') value.enabled = true;
        if (!Number.isFinite(value.blur)) value.blur = defaults.blur;
        if (!Number.isFinite(value.dim)) value.dim = defaults.dim;
        if (!value.hidden || typeof value.hidden !== 'object' || Array.isArray(value.hidden)) value.hidden = {};
        value.blur = Math.max(8, Math.min(50, value.blur));
        value.dim = Math.max(20, Math.min(100, value.dim));
        return value;
    }

    function save() {
        context()?.saveSettingsDebounced?.();
    }

    function locale() {
        try {
            const stored = localStorage.getItem('language');
            if (stored && stored.toLowerCase() !== 'default') return stored.toLowerCase().slice(0, 2);
        } catch (_) { /* use browser locale */ }
        return (navigator.language || 'en').toLowerCase().slice(0, 2);
    }

    async function loadI18n() {
        for (const language of [locale(), 'en']) {
            try {
                const response = await fetch(`scripts/extensions/third-party/${MODULE_NAME}/i18n/${language}.json`, { cache: 'no-cache' });
                if (response.ok) {
                    i18n = await response.json();
                    return;
                }
            } catch (_) { /* try fallback */ }
        }
    }

    function t(key) {
        return i18n[key] || key;
    }

    function botKey() {
        const ctx = context();
        if (ctx?.groupId) return `group:${ctx.groupId}`;
        if (ctx?.characterId != null) return ctx.characters?.[ctx.characterId]?.avatar || `character:${ctx.characterId}`;
        return 'no-character';
    }

    function chatKey() {
        const ctx = context();
        const id = ctx?.getCurrentChatId?.() ?? ctx?.chatId ?? 'no-chat';
        return `${botKey()}::${id}`;
    }

    function hash(value) {
        let result = 2166136261;
        for (let index = 0; index < value.length; index++) {
            result ^= value.charCodeAt(index);
            result = Math.imul(result, 16777619);
        }
        return (result >>> 0).toString(36);
    }

    function imageKey(image) {
        const message = image.closest('.mes');
        const messageId = message?.getAttribute('mesid') || 'unknown';
        const images = message ? Array.from(message.querySelectorAll('.mes_text img[data-iig-instruction]')) : [image];
        const index = Math.max(0, images.indexOf(image));
        return `${messageId}:${index}:${hash(image.currentSrc || image.src || '')}`;
    }

    function hiddenSet(create = false) {
        const state = settings().hidden;
        const scope = chatKey();
        if (!Array.isArray(state[scope])) {
            if (!create) return new Set();
            state[scope] = [];
        }
        return new Set(state[scope]);
    }

    function applyAppearance(image) {
        if (!(image instanceof HTMLImageElement) || !image.matches(IMAGE_SELECTOR)) return;
        cleanLegacyImageControls(image);
        const enabled = settings().enabled;
        const isHidden = enabled && hiddenSet().has(imageKey(image));
        image.classList.toggle('stib-image', enabled);
        image.classList.toggle('stib-blurred', isHidden);
        image.style.setProperty('--stib-blur', `${settings().blur}px`);
        image.style.setProperty('--stib-dim', `${settings().dim / 100}`);

        if (enabled) {
            const button = ensureButton(image);
            const label = isHidden ? t('image.reveal') : t('image.hide');
            button.classList.toggle('stib-is-hidden', isHidden);
            button.setAttribute('aria-pressed', String(isHidden));
            button.setAttribute('aria-label', label);
            button.title = label;
            button.innerHTML = `<i class="fa-solid ${isHidden ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i>`;
        } else {
            cleanImage(image);
        }
    }

    function ensureButton(image) {
        let wrapper = image.closest('.iig-image-wrapper');
        const ownWrapper = image.closest('.stib-image-wrapper');

        if (wrapper && ownWrapper && wrapper !== ownWrapper) {
            ownWrapper.querySelector(`:scope > .${BUTTON_CLASS}`)?.remove();
            ownWrapper.before(wrapper);
            ownWrapper.remove();
        } else if (!wrapper) {
            wrapper = ownWrapper;
        }

        if (!wrapper) {
            wrapper = document.createElement('span');
            wrapper.className = 'stib-image-wrapper';
            image.replaceWith(wrapper);
            wrapper.appendChild(image);
        }

        let button = wrapper.querySelector(`:scope > .${BUTTON_CLASS}`);
        if (!button) {
            button = document.createElement('button');
            button.type = 'button';
            button.className = BUTTON_CLASS;
            if (wrapper.classList.contains('iig-image-wrapper')) button.classList.add('iig-action-btn');
            wrapper.appendChild(button);
        }
        return button;
    }

    function cleanLegacyImageControls(image) {
        if (image.getAttribute('role') === 'button' && image.hasAttribute('aria-pressed')) {
            image.removeAttribute('role');
            image.removeAttribute('aria-pressed');
            image.removeAttribute('aria-label');
            image.removeAttribute('title');
        }
        if (image.dataset.stibTabindex === 'added') {
            image.removeAttribute('tabindex');
            delete image.dataset.stibTabindex;
        }
    }

    function cleanImage(image) {
        cleanLegacyImageControls(image);
        image.classList.remove('stib-image', 'stib-blurred');
        image.style.removeProperty('--stib-blur');
        image.style.removeProperty('--stib-dim');

        const wrapper = image.closest('.iig-image-wrapper, .stib-image-wrapper');
        wrapper?.querySelector(`:scope > .${BUTTON_CLASS}`)?.remove();
        if (wrapper?.classList.contains('stib-image-wrapper')) wrapper.replaceWith(image);
    }

    function scan(root = document) {
        if (root instanceof HTMLImageElement && root.matches(IMAGE_SELECTOR)) applyAppearance(root);
        root.querySelectorAll?.(IMAGE_SELECTOR).forEach(applyAppearance);
    }

    function refresh() {
        document.querySelectorAll(IMAGE_SELECTOR).forEach(applyAppearance);
    }

    function toggleImage(image) {
        const state = settings();
        if (!state.enabled) return;
        const scope = chatKey();
        const values = hiddenSet(true);
        const key = imageKey(image);
        if (values.has(key)) values.delete(key); else values.add(key);
        state.hidden[scope] = Array.from(values);
        save();
        applyAppearance(image);
    }

    function onClick(event) {
        const button = event.target instanceof Element ? event.target.closest(`.${BUTTON_CLASS}`) : null;
        if (!button || !settings().enabled) return;
        const image = button.parentElement?.querySelector('img[data-iig-instruction]');
        if (!(image instanceof HTMLImageElement) || !image.matches(IMAGE_SELECTOR)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleImage(image);
    }

    function clearHidden() {
        settings().hidden = {};
        save();
        refresh();
    }

    function addSettings() {
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (!host) return false;
        if (document.getElementById('stib-settings')) return true;
        const state = settings();
        host.insertAdjacentHTML('beforeend', `
            <div id="stib-settings" class="stib-settings">
                <div class="inline-drawer">
                    <div class="inline-drawer-toggle inline-drawer-header">
                        <b><i class="fa-solid fa-eye-slash"></i> ${t('app.title')}</b>
                        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                    </div>
                    <div class="inline-drawer-content">
                        <div class="stib-card">
                            <p class="stib-intro">${t('set.intro')}</p>
                            <label class="stib-row stib-toggle">
                                <span class="stib-copy"><strong>${t('set.enabled')}</strong><small>${t('set.enabledDesc')}</small></span>
                                <input id="stib-enabled" type="checkbox" ${state.enabled ? 'checked' : ''}>
                            </label>
                            <label class="stib-range-row">
                                <span class="stib-range-head"><strong>${t('set.blur')}</strong><output id="stib-blur-value">${state.blur}px</output></span>
                                <input id="stib-blur" type="range" min="8" max="50" step="1" value="${state.blur}">
                            </label>
                            <label class="stib-range-row">
                                <span class="stib-range-head"><strong>${t('set.dim')}</strong><output id="stib-dim-value">${state.dim}%</output></span>
                                <input id="stib-dim" type="range" min="20" max="100" step="5" value="${state.dim}">
                            </label>
                            <button id="stib-clear" type="button" class="stib-button menu_button">
                                <i class="fa-solid fa-eye"></i> ${t('set.clear')}
                            </button>
                            <p class="stib-foot"><i class="fa-solid fa-circle-info"></i> ${t('set.hint')}</p>
                        </div>
                    </div>
                </div>
            </div>`);

        const panel = document.getElementById('stib-settings');
        panel.querySelector('#stib-enabled').addEventListener('change', (event) => {
            settings().enabled = event.target.checked;
            save();
            refresh();
        });
        panel.querySelector('#stib-blur').addEventListener('input', (event) => {
            settings().blur = Number(event.target.value);
            panel.querySelector('#stib-blur-value').value = `${event.target.value}px`;
            save();
            refresh();
        });
        panel.querySelector('#stib-dim').addEventListener('input', (event) => {
            settings().dim = Number(event.target.value);
            panel.querySelector('#stib-dim-value').value = `${event.target.value}%`;
            save();
            refresh();
        });
        panel.querySelector('#stib-clear').addEventListener('click', clearHidden);
        return true;
    }

    function bindEvent(name, handler) {
        const ctx = context();
        const event = ctx?.eventTypes?.[name] || ctx?.event_types?.[name];
        if (!event || !ctx?.eventSource?.on) return;
        ctx.eventSource.on(event, handler);
        eventBindings.push([event, handler]);
    }

    async function init() {
        await loadI18n();
        settings();
        addSettings();
        const settingsTimer = setInterval(() => {
            if (addSettings()) clearInterval(settingsTimer);
        }, 500);

        document.addEventListener('click', onClick, true);
        observer = new MutationObserver((records) => {
            for (const record of records) {
                if (record.type === 'attributes') applyAppearance(record.target);
                record.addedNodes.forEach((node) => {
                    if (node instanceof Element) scan(node);
                });
            }
        });
        const chat = document.getElementById('chat');
        if (chat) observer.observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data-iig-instruction'] });

        ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MORE_MESSAGES_LOADED', 'CHAT_CHANGED']
            .forEach((name) => bindEvent(name, () => setTimeout(refresh, 0)));
        scan();

        window.__stImageBlurDispose = () => {
            clearInterval(settingsTimer);
            observer?.disconnect();
            document.removeEventListener('click', onClick, true);
            const ctx = context();
            eventBindings.forEach(([event, handler]) => ctx?.eventSource?.removeListener?.(event, handler));
            document.querySelectorAll(IMAGE_SELECTOR).forEach(cleanImage);
            document.getElementById('stib-settings')?.remove();
            delete window.__stImageBlurDispose;
        };
        console.log(`${LOG} initialized.`);
    }

    if (window.jQuery) window.jQuery(init);
    else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
