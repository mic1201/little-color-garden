import {reviewPolicy} from './app-reviews.js';
import {language, t} from './language.js';
const PURCHASE_STATUS = {
  purchased: t('全螢幕廣告已永久移除。'),
  legacyPurchased: t('廣告已永久移除。'),
  notPurchased: t('此商店帳號沒有移除廣告的購買紀錄。'),
  pending: t('購買等待付款或核准，完成後會自動更新。'),
  cancelled: t('已取消。'),
  unavailable: t('商店暫時無法使用，請稍後再試。'),
};

const PARENT_AUTH_STATUS = {
  authenticationFailed: t('裝置驗證未通過，請家長再試一次。'),
  passcodeNotSet: t('請先在系統設定啟用裝置密碼，再完成家長驗證。'),
  invalidPIN: t('家長 PIN 不正確，請再試一次。'),
  locked: t('輸入錯誤次數過多，請稍後再試。'),
  unavailable: t('目前無法完成家長驗證，請稍後再試。'),
};

async function getStoreState(store) {
  let timer;
  try {
    return await Promise.race([
      store.getState(),
      new Promise((_, reject) => { timer = setTimeout(reject, 15_000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function setupDrawingAd(document, ads, compareFormats, defaultFormat) {
  const view = document.defaultView;
  if (!view || !ads?.loadDrawingAd) return () => {};

  const slot = document.querySelector('#drawing-test-ad');
  const formatSelect = compareFormats ? document.querySelector('#drawing-ad-test-format') : null;
  const formatPreference = 'lcg-drawing-test-ad-format';
  let format = defaultFormat;
  if (formatSelect) {
    try {
      if (view.localStorage?.getItem(formatPreference) === 'native') format = 'native';
    } catch {
      // The comparison still works without local storage.
    }
    formatSelect.value = format;
  }
  let request;
  let loaded = false;
  let legacyOwned = false;
  let lastPosition;

  function positionAd() {
    if (!loaded) return;
    const {left, top, width, height} = slot.getBoundingClientRect();
    // The native ad sits above the WebView, so dialog stacking does not hide it automatically.
    const visible = width > 0 && height > 0 && !document.querySelector('dialog[open]');
    const position = visible
      ? {x: left, y: top, width, height, viewportWidth: view.innerWidth}
      : {width: 0};
    const key = JSON.stringify(position);
    if (key === lastPosition) return;
    lastPosition = key;
    ads.positionDrawingAd(position).catch(() => {});
  }

  async function syncAd(replace = false) {
    if (document.hidden || view.navigator.onLine === false || legacyOwned) {
      if (request) {
        request = undefined;
        loaded = false;
        lastPosition = undefined;
        ads.hideDrawingAd().catch(() => {});
      }
      return;
    }
    if (request && replace !== true) return;
    loaded = false;
    lastPosition = undefined;
    const loading = ads.loadDrawingAd({format});
    request = loading;
    const result = await loading.catch(() => null);
    if (request !== loading || result?.status !== 'loaded') return;
    loaded = true;
    positionAd();
  }

  formatSelect?.addEventListener('change', () => {
    if (formatSelect.value === format) return;
    format = formatSelect.value;
    try {
      view.localStorage?.setItem(formatPreference, format);
    } catch {
      // Keep the new format for the current session.
    }
    syncAd(true);
  });

  // Reserve the banner row before requesting an ad so the canvas never shifts when it loads.
  slot.hidden = false;
  slot.parentElement?.classList.add('has-drawing-ad');
  const sizeObserver = new view.ResizeObserver(positionAd);
  sizeObserver.observe(slot);
  const dialogObserver = new view.MutationObserver(positionAd);
  dialogObserver.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
  view.addEventListener('resize', positionAd);
  view.addEventListener('online', syncAd);
  view.addEventListener('offline', syncAd);
  document.addEventListener('visibilitychange', syncAd);
  syncAd();

  return (state) => {
    if (state === 'unknown') return;
    const hadLegacy = legacyOwned;
    legacyOwned = state === 'legacyPurchased';
    if (hadLegacy !== legacyOwned) syncAd();
  };
}

export function setupAdultActions(document, capacitor, onBoardAccessChanged, onParentAuthorized) {
  const byId = (id) => document.querySelector(`#${id}`);
  const parent = byId('parent-dialog');
  const parentTools = byId('parent-tools');
  const parentGate = byId('parent-gate');
  const gateStatus = byId('parent-gate-status');
  const gateRetry = byId('parent-gate-retry');
  const dialog = byId('adult-confirm');
  const dialogTitle = byId('adult-confirm-title');
  const dialogMessage = byId('adult-confirm-message');
  const submit = byId('adult-confirm-submit');
  const cancel = byId('adult-confirm-cancel');
  const settings = byId('purchase-settings');
  const authStatus = byId('parent-auth-status');
  const controls = byId('purchase-controls');
  const pinSettings = byId('parent-pin-settings');
  const pinRemove = byId('parent-pin-remove');
  const buy = byId('remove-ads');
  const restore = byId('restore-purchases');
  const purchaseStatus = byId('purchase-status');
  const interstitialControls = byId('interstitial-test-controls');
  const interstitialSelect = byId('interstitial-test-mode');
  const interstitialStatus = byId('interstitial-test-status');
  const store = capacitor?.isPluginAvailable('DrawingStore') ? capacitor.Plugins.DrawingStore : null;
  const legacyTestAds = ['PaperTestAds', 'ParentTestAds']
    .map(name => capacitor?.isPluginAvailable(name) ? capacitor.Plugins[name] : null)
    .find(Boolean);
  const androidAds = capacitor?.isPluginAvailable('DrawingAds') ? capacitor.Plugins.DrawingAds : null;
  const ads = androidAds ?? legacyTestAds;
  const deviceAuth = capacitor?.getPlatform?.() === 'ios';
  byId('ios-privacy-policy').hidden = !deviceAuth;
  const androidTest = androidAds && capacitor.isPluginAvailable('LocalTestTools');
  const canUseAdTests = store && (androidTest || (deviceAuth && capacitor.isPluginAvailable('PaperTestAds')));
  const boardStore = Boolean(store && deviceAuth && !legacyTestAds);
  const statusMessages = boardStore ? {
    ...PURCHASE_STATUS,
    purchased: t('所有畫板已解鎖。'),
    notPurchased: t('此 Apple 帳號沒有解鎖畫板的購買紀錄。'),
  } : PURCHASE_STATUS;
  const interstitialTestControls = androidTest ? androidAds : store;
  const updateDrawingAd = setupDrawingAd(document, ads, canUseAdTests,
    androidAds || canUseAdTests ? 'banner' : 'native');
  const drawingFormatControls = byId('drawing-ad-test-controls');
  const drawingFormatSelect = byId('drawing-ad-test-format');
  let resolvePrompt;
  let promptTimer;
  let settingsTimer;
  let openingParent = false;
  let parentAuthorized = false;
  let openPurchasesAfterGate = false;
  let openingSettings = false;
  let busy = false;
  let hasPIN = false;
  let price;
  let entitlement = 'unknown';
  let interstitialMode = 'store';
  let parentSession = 0;
  let pressedBackdrop = false;

  const reviewBridge = deviceAuth ? (legacyTestAds ? null : store)
    : capacitor?.isPluginAvailable('ParentReviews') && !androidTest ? capacitor.Plugins.ParentReviews : null;
  const reviews = reviewBridge && reviewPolicy(() => window.localStorage);
  const feedbackGate = byId('feedback-gate');
  const rate = byId('rate-app');
  const reviewStatus = byId('review-status');
  let reviewTimer;
  let feedbackAuthorized = false;
  function lockFeedback() {
    clearTimeout(reviewTimer);
    feedbackAuthorized = false;
    rate.hidden = true;
    feedbackGate.hidden = !reviews || deviceAuth;
    reviewStatus.hidden = true;
    if (reviews && !deviceAuth) reviewBridge.lock().catch(() => {});
  }
  function feedbackError(message) {
    reviewStatus.hidden = false;
    reviewStatus.textContent = message;
  }
  function showFeedback(auto) {
    if (!reviews || !isCurrent(parentSession)) return;
    const session = parentSession;
    feedbackAuthorized = true;
    feedbackGate.hidden = true;
    rate.hidden = false;
    reviewStatus.hidden = true;
    const active = () => feedbackAuthorized && canUseParentTools(session);
    const send = options => reviewBridge.review(options);
    rate.onclick = async () => {
      if (!await reviews.run(true, active, send) && active()) {
        feedbackError(t('暫時無法開啟商店。'));
      }
    };
    if (!deviceAuth) reviewTimer = setTimeout(lockFeedback, 115000);
    if (auto) void reviews.run(false, active, send);
  }
  if (reviews && !deviceAuth) {
    feedbackGate.hidden = false;
    feedbackGate.onclick = async () => {
      if (feedbackGate.disabled || !parent.open) return;
      feedbackGate.disabled = true;
      try {
        const verified = await reviewBridge.verify({language});
        // The Android system credential screen may temporarily hide the WebView.
        if (document.hidden) await new Promise(resolve =>
          document.addEventListener('visibilitychange', resolve, {once: true}));
        if (!parent.open) return;
        if (verified.ok) showFeedback(true);
        else feedbackError(t('請先設定裝置螢幕鎖定並完成家長驗證。'));
      } catch { feedbackError(t('目前無法完成家長驗證，請稍後再試。')); }
      finally { feedbackGate.disabled = false; }
    };
  }

  function isParentBackdrop(event) {
    if (event.target !== parent) return false;
    const {left, top, right, bottom} = parent.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  }

  function isCurrent(session) {
    return session === parentSession && parent.open && !document.hidden;
  }

  function canUseParentTools(session) {
    return isCurrent(session) && (!deviceAuth || parentAuthorized);
  }

  if (deviceAuth) {
    parentTools.hidden = true;
    parentGate.hidden = false;
    parentTools.addEventListener('click', (event) => {
      if (!canUseParentTools(parentSession) && event.target.closest?.('a[href]')) {
        event.preventDefault();
      }
    });
    gateRetry.onclick = () => openParent();
  }

  function finishPrompt(value = false) {
    const resolve = resolvePrompt;
    resolvePrompt = undefined;
    clearTimeout(promptTimer);
    if (dialog.open) dialog.close();
    resolve?.(value);
  }

  function prompt(title, message, button) {
    if (!isCurrent(parentSession) || resolvePrompt) return Promise.resolve(false);
    dialogTitle.textContent = title;
    dialogMessage.textContent = message;
    submit.textContent = button;
    dialog.showModal();
    cancel.focus();
    return new Promise((resolve) => {
      resolvePrompt = resolve;
      promptTimer = setTimeout(finishPrompt, 60_000);
    });
  }

  async function confirm(title, message, button) {
    const session = parentSession;
    if (!canUseParentTools(session)) return false;
    if (!await prompt(title, message, button)) return false;
    return () => canUseParentTools(session);
  }

  async function openParent(showPurchases = false) {
    if (document.hidden) return;
    if (!parent.open) parent.showModal();
    if (!deviceAuth || parentAuthorized) {
      if (showPurchases) return openPurchaseSettings();
      return;
    }
    if (showPurchases) openPurchasesAfterGate = true;
    if (openingParent) return;
    const session = parentSession;
    openingParent = true;
    gateRetry.disabled = true;
    gateStatus.textContent = '';
    try {
      const result = await store?.authorizeParent({language});
      if (!isCurrent(session)) return;
      if (result?.status !== 'authorized') {
        gateStatus.textContent = PARENT_AUTH_STATUS[result?.status ?? 'unavailable'] ?? '';
        return;
      }
      hasPIN = result.hasPIN;
      parentAuthorized = true;
      parentGate.hidden = true;
      parentTools.hidden = false;
      settingsTimer = setTimeout(() => parent.close(), 120_000);
      onParentAuthorized?.();
      showFeedback(!openPurchasesAfterGate);
      if (openPurchasesAfterGate) {
        openPurchasesAfterGate = false;
        return openPurchaseSettings();
      }
    } catch {
      if (isCurrent(session)) gateStatus.textContent = PARENT_AUTH_STATUS.unavailable;
    } finally {
      openingParent = false;
      gateRetry.disabled = false;
    }
  }

  function renderPurchaseControls() {
    const purchased = entitlement === 'purchased' || entitlement === 'legacyPurchased';
    buy.disabled = busy || !price || purchased || entitlement === 'pending';
    restore.disabled = busy;
    const productName = boardStore ? t('解鎖所有畫板') : t('永久移除全螢幕廣告');
    buy.textContent = boardStore && purchased ? t('已解鎖所有畫板') : price && !purchased ? `${productName} ${price}` : productName;
    byId('purchase-scope').hidden = entitlement === 'legacyPurchased';
    pinSettings.hidden = !deviceAuth;
    pinSettings.disabled = busy;
    pinSettings.textContent = hasPIN ? t('更改家長 PIN') : t('設定家長 PIN');
    pinRemove.hidden = !deviceAuth || !hasPIN;
    pinRemove.disabled = busy;
    drawingFormatControls.hidden = !canUseAdTests;
    drawingFormatSelect.disabled = busy;
    interstitialControls.hidden = !canUseAdTests;
    interstitialSelect.disabled = busy;
    interstitialSelect.value = interstitialMode;
  }

  function updateEntitlement(state) {
    if (['purchased', 'legacyPurchased', 'notPurchased', 'pending', 'unknown'].includes(state)) {
      const accessChanged = (entitlement === 'purchased') !== (state === 'purchased');
      entitlement = state;
      if (boardStore && accessChanged) onBoardAccessChanged?.();
    }
    updateDrawingAd(entitlement);
    renderPurchaseControls();
  }

  function closeControls() {
    pressedBackdrop = false;
    parentSession++;
    if (!feedbackGate.disabled) lockFeedback();
    finishPrompt();
    clearTimeout(settingsTimer);
    controls.hidden = true;
    settings.hidden = !store;
    authStatus.textContent = '';
    if (deviceAuth) {
      parentAuthorized = false;
      openPurchasesAfterGate = false;
      parentTools.hidden = true;
      parentGate.hidden = false;
      gateStatus.textContent = '';
      store?.lockParent().catch(() => {});
    }
  }

  async function updatePIN(remove) {
    const session = parentSession;
    if (busy || controls.hidden || !canUseParentTools(session)) return;
    if (remove && !await prompt(t('移除額外家長 PIN？'), t('每次開啟大人幫手仍需完成裝置驗證。'), t('移除 PIN'))) return;
    if (busy || controls.hidden || !canUseParentTools(session)) return;
    busy = true;
    renderPurchaseControls();
    try {
      const result = await store.configureParentPIN({remove, language});
      if (!isCurrent(session)) return;
      if (result.status === 'saved') {
        hasPIN = result.hasPIN;
        authStatus.textContent = hasPIN ? t('家長 PIN 已儲存。') : t('已移除額外 PIN，裝置驗證仍啟用。');
      } else if (result.status !== 'cancelled') authStatus.textContent = PARENT_AUTH_STATUS.unavailable;
    } catch {
      if (isCurrent(session)) authStatus.textContent = PARENT_AUTH_STATUS.unavailable;
    } finally {
      busy = false;
      renderPurchaseControls();
    }
  }

  async function changeInterstitialMode() {
    const session = parentSession;
    if (busy || controls.hidden || !isCurrent(session)) return;
    const mode = interstitialSelect.value;
    busy = true;
    renderPurchaseControls();
    interstitialSelect.value = mode;
    try {
      const result = await interstitialTestControls.setInterstitialTestMode({mode});
      if (result.interstitialTestMode !== mode) throw new Error('Test mode was not set');
      interstitialMode = mode;
      if (mode !== 'removed') ads.preparePaperAd().catch(() => {});
      if (isCurrent(session)) interstitialStatus.textContent = t('已切換。回到畫布換一張不同的畫板即可測試。');
    } catch {
      if (isCurrent(session)) interstitialStatus.textContent = t('無法切換，請重新開啟廣告與購買。');
    } finally {
      busy = false;
      renderPurchaseControls();
    }
  }

  async function runStoreAction(action) {
    if (busy || controls.hidden || !canUseParentTools(parentSession)) return;
    busy = true;
    renderPurchaseControls();
    try {
      const result = await (action === 'getState' ? getStoreState(store) : store[action]());
      if (action === 'getState') {
        price = result.price;
        const mode = androidTest
          ? await androidAds.getInterstitialTestMode().catch(() => null)
          : result;
        if (canUseAdTests && mode?.interstitialTestMode) interstitialMode = mode.interstitialTestMode;
      }
      updateEntitlement(result.entitlement);
      const status = result.status ?? (boardStore && action === 'getState' && result.entitlement === 'notPurchased' ? undefined : result.entitlement);
      purchaseStatus.textContent = statusMessages[status] ?? (price ? '' : statusMessages.unavailable);
    } catch {
      if (action === 'getState') price = undefined;
      purchaseStatus.textContent = statusMessages.unavailable;
    } finally {
      busy = false;
      renderPurchaseControls();
    }
  }

  byId('adult-confirm-form').onsubmit = (event) => {
    event.preventDefault();
    finishPrompt(true);
  };
  cancel.onclick = () => finishPrompt();
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishPrompt();
  });
  // A modal retargets backdrop taps to the dialog itself, including touch clicks.
  parent.addEventListener('pointerdown', (event) => {
    pressedBackdrop = isParentBackdrop(event);
  });
  parent.addEventListener('pointercancel', () => { pressedBackdrop = false; });
  parent.addEventListener('click', (event) => {
    const dismiss = pressedBackdrop && isParentBackdrop(event);
    pressedBackdrop = false;
    if (dismiss && parent.open) parent.close();
  });
  parent.addEventListener('close', closeControls);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (deviceAuth && parent.open) parent.close();
    else closeControls();
  });

  async function openPurchaseSettings() {
    const session = parentSession;
    if (busy || openingSettings || !controls.hidden || !canUseParentTools(session)) return;
    openingSettings = true;
    authStatus.textContent = '';
    interstitialStatus.textContent = '';
    try {
      if (!deviceAuth && !await prompt(t('開啟廣告與購買？'), t('請由大人操作購買或恢復購買。'), t('繼續'))) return;
      if (!canUseParentTools(session)) return;
      controls.hidden = false;
      settings.hidden = true;
      if (!deviceAuth) settingsTimer = setTimeout(closeControls, 120_000);
      purchaseStatus.textContent = t('正在連線到商店…');
      if (boardStore) controls.scrollIntoView?.({block: 'nearest'});
      await runStoreAction('getState');
    } finally {
      openingSettings = false;
    }
  }

  if (store) {
    const purchasePrivacy = byId('purchase-privacy');
    purchasePrivacy.hidden = false;
    settings.hidden = false;
    if (boardStore) {
      settings.textContent = t('畫板與購買');
      controls.setAttribute('aria-label', t('畫板與購買'));
      byId('purchase-scope').textContent = t('一次購買，永久解鎖所有畫板。');
      purchasePrivacy.textContent = t('家長可以在「畫板與購買」購買或恢復購買。Apple 處理付款，App 使用商店回傳的交易資訊確認畫板解鎖權益。');
    }
    settings.onclick = openPurchaseSettings;
    buy.onclick = () => runStoreAction('purchase');
    restore.onclick = () => runStoreAction('restore');
    if (canUseAdTests) interstitialSelect.onchange = changeInterstitialMode;
    pinSettings.onclick = () => updatePIN(false);
    pinRemove.onclick = () => updatePIN(true);
    const entitlementListener = store.addListener('entitlementChanged', ({entitlement: state}) => {
      updateEntitlement(state);
      if (!busy && !controls.hidden) purchaseStatus.textContent = boardStore && state === 'notPurchased' ? '' : statusMessages[state] ?? '';
    });
    Promise.resolve(entitlementListener).catch(() => {});
    if (boardStore) {
      store.getBoardAccess().then(({entitlement: state}) => {
        if (entitlement === 'unknown') updateEntitlement(state);
      }).catch(() => {});
    }
  }
  if (legacyTestAds || androidTest) byId('test-ads-privacy').hidden = false;
  if (androidAds && !androidTest) byId('live-ads-privacy').hidden = false;
  return {
    confirm,
    openParent,
    completedArtwork: () => reviews?.completed(),
    hasLockedBoards: () => boardStore && entitlement !== 'purchased',
    openBoardPurchase() {
      if (boardStore) return openParent(true);
    },
  };
}
