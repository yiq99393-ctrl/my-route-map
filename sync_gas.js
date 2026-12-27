// ==========================================
// Firebase Realtime Database 同期エンジン（GAS代替）
// ==========================================
const FB_BASE = () => (typeof FIREBASE_DB_URL !== "undefined" ? FIREBASE_DB_URL : "https://route-memo-364d5-default-rtdb.asia-southeast1.firebasedatabase.app");

async function fbGet(path) {
  const res = await fetch(`${FB_BASE()}/${path}.json?_t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Firebase GET error: ${res.status}`);
  return await res.json();
}

async function fbPut(path, data) {
  const res = await fetch(`${FB_BASE()}/${path}.json`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error(`Firebase PUT error: ${res.status}`);
  return await res.json();
}

async function fbDelete(path) {
  const res = await fetch(`${FB_BASE()}/${path}.json`, { method: "DELETE" });
  if (!res.ok) throw new Error(`Firebase DELETE error: ${res.status}`);
  return true;
}

// 1. 図形（道路・建物・付箋・標識・マーカー）の保存
async function syncAnnotationsToGas() {
  saveAnnotationsLocal();
  try {
    if (!Array.isArray(mapAnnotations) || mapAnnotations.length === 0) {
      await fbDelete("shared_annotations_v1");
    } else {
      await fbPut("shared_annotations_v1", mapAnnotations);
    }
  } catch (e) {
    console.error("図形同期エラー:", e);
  }
}

function syncSlidersToSelectedBuilding() {
  if (selectedAnnotationIndex === -1) return;
  const item = mapAnnotations[selectedAnnotationIndex];
  if (item && (item.type === "building" || item.type === "eraser")) {
    document.getElementById("shapeWidthSlider").value = item.wMeters || 18;
    document.getElementById("shapeHeightSlider").value = item.hMeters || 14;
    document.getElementById("shapeAngleSlider").value = item.angle || 0;
  }
}

function syncAnnotationsToSavedPins(pushGas = false) {
  saveAnnotationsLocal();
  if (pushGas) syncAnnotationsToGas();
}

// 2. オフライン送信
function sendOfflineStatusToGas() {
  if (!currentStaffCode || isAdminMode || (typeof isStoreMode !== "undefined" && isStoreMode)) return;
  const payload = JSON.stringify({
    online: false,
    staffName: currentUser || "",
    staffCode: currentStaffCode,
    ts: 0
  });
  try {
    fetch(`${FB_BASE()}/live_loc/${currentStaffCode}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true
    });
  } catch (e) {}
}

// 3. 現在地の即時送信
async function pushLiveLocationToGas(lat, lng, speedKmh, forceImmediate = false) {
  if (!currentUser || !currentStaffCode || isAdminMode || (typeof isStoreMode !== "undefined" && isStoreMode)) return;
  if (document.visibilityState === "hidden") return;
  if (!forceImmediate && Date.now() - lastLocationPushTime < 4000) return;
  lastLocationPushTime = Date.now();
  try {
    await fbPut(`live_loc/${currentStaffCode}`, {
      online: true,
      staffName: currentUser,
      staffCode: currentStaffCode,
      lat: Number(lat),
      lng: Number(lng),
      speedKmh: speedKmh || 0,
      isNavigating: isNavigating,
      destName: navDestination ? navDestination.name : "",
      destLat: navDestination ? navDestination.lat : null,
      destLng: navDestination ? navDestination.lng : null,
      updatedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      ts: Date.now()
    });
  } catch (e) {}
}

// 4. 全データの高速取得
async function fetchPins(isBackgroundSync = false) {
  try {
    const db = await fbGet("");
    if (!db) {
      mapAnnotations = [];
      savedPins = [];
      liveStaffLocations = [];
      renderAnnotations();
      renderLiveStaffMarkers();
      renderPinsOnMap();
      return;
    }

    // 1) 図形データ
    const annos = db.shared_annotations_v1;
    if (Array.isArray(annos)) {
      mapAnnotations = annos;
      convertLegacyBlueBuildings();
      saveAnnotationsLocal();
      renderAnnotations();
    } else if (annos === undefined || annos === null) {
      mapAnnotations = [];
      saveAnnotationsLocal();
      renderAnnotations();
    }

    // 1.5) 住宅地図スタンプ
    const stamps = db.shared_jutaku_stamps_v1;
    if (Array.isArray(stamps) && typeof window.rmApplySharedJutakuStamps === "function") {
      window.rmApplySharedJutakuStamps(stamps);
    } else if (typeof window.rmApplySharedJutakuStamps === "function" && (stamps === undefined || stamps === null)) {
      window.rmApplySharedJutakuStamps([]);
    }

    // 2) 配達完了通知（管理者・店舗向け）
    const adhocMap = db.adhoc_complete || {};
    const currentAdhocIds = new Set(Object.keys(adhocMap));
    if (isAdminMode || (typeof isStoreMode !== "undefined" && isStoreMode)) {
      Object.entries(adhocMap).forEach(([aid, info]) => {
        if (!info || knownAdhocCompleteIds === null || knownAdhocCompleteIds.has(aid)) return;
        if (info.staffName !== currentUser && (Date.now() - (info.ts || 0) < 300000)) {
          const who = info.staffName || "スタッフ";
          const where = info.place || "配達先";
          const notePart = info.note ? `（${info.note}）` : "";
          showLiveToast(
            `✅ ${who}さんが「${where}」${notePart}の配達を完了しました`,
            false,
            `${who}さんが、${where}の配達を完了しました`
          );
        }
      });
    }
    knownAdhocCompleteIds = currentAdhocIds;

    // 3) 店舗・管理者からの転送指令チェック（一般スタッフ）
    if (!isAdminMode && !(typeof isStoreMode !== "undefined" && isStoreMode) && currentStaffCode) {
      const cmd = db.dispatch_cmd && db.dispatch_cmd[currentStaffCode];
      if (cmd && cmd.cmdId && cmd.cmdId !== lastAppliedDispatchId && (Date.now() - (cmd.ts || 0) < 300000)) {
        lastAppliedDispatchId = cmd.cmdId;
        localStorage.setItem("routeMemoLastDispatchId", cmd.cmdId);
        if (typeof window.addTransferredDeliveryToMyList === "function") {
  window.addTransferredDeliveryToMyList(cmd);
}
        await applyIncomingDispatchCommand(cmd);
      }
    }

    // 4) スタッフ現在地
    const liveObj = db.live_loc || {};
    liveStaffLocations = [];
    Object.values(liveObj).forEach((info) => {
      if (!info) return;
      const lat = parseFloat(info.lat);
      const lng = parseFloat(info.lng);
      const isOnline = info.online !== false && info.ts && (Date.now() - Number(info.ts) <= 45000);
      if (isOnline && !isNaN(lat) && !isNaN(lng) && (lat !== 0 || lng !== 0) && info.staffCode !== currentStaffCode) {
        liveStaffLocations.push({
          lat, lng,
          staffName: info.staffName || "スタッフ",
          staffCode: info.staffCode || "",
          speedKmh: info.speedKmh || 0,
          isNavigating: Boolean(info.isNavigating),
          destName: info.destName || "",
          destLat: info.destLat || null,
          destLng: info.destLng || null,
          updatedAt: info.updatedAt || ""
        });
      }
    });
    renderLiveStaffMarkers();
    if ((isAdminMode || (typeof isStoreMode !== "undefined" && isStoreMode)) && document.getElementById("staffLiveSheet").style.display === "block") {
      renderStaffLiveListContent();
    }
    if ((isAdminMode || (typeof isStoreMode !== "undefined" && isStoreMode)) && watchedStaffCode) {
      const stillOnline = liveStaffLocations.some(s => s.staffCode === watchedStaffCode);
      if (!stillOnline) {
        stopAdminStaffWatch();
        showLiveToast("ℹ️ 監視中のスタッフがアプリを閉じたため監視を終了しました");
      } else {
        updateAdminWatchedStaffView();
      }
    }

    // 5) 配達ピン＆検索辞書
    const pinsObj = db.pins || {};
    savedPins = [];
    searchDictPins = [];
    Object.values(pinsObj).forEach(p => {
      if (!p) return;
      const meta = parsePinExtra(p.memo);
      if (meta.isSearchDict) searchDictPins.push(p);
      else savedPins.push(p);
    });
    const pinCountEl = document.getElementById("pinCount");
    if (pinCountEl) pinCountEl.textContent = savedPins.length;
    renderPinsOnMap();

  } catch (e) {
    if (!isBackgroundSync) console.error("Firebase取得失敗:", e);
  }
}

// 5. 配達完了通知の送信
async function sendAdhocCompletionNotification(placeName, noteText, lat, lng, alsoSavePin) {
  const posLat = lat || (userPos ? userPos.lat : (map ? map.getCenter().lat : 42.902));
  const posLng = lng || (userPos ? userPos.lng : (map ? map.getCenter().lng : 140.758));
  const resolvedPlace = (placeName || "").trim() ||
    (navDestination && navDestination.name) ||
    lastSearchedAddress ||
    `配達先 (${Number(posLat).toFixed(4)}, ${Number(posLng).toFixed(4)})`;

  closeSheets();
  clearTargetFlag();

  const adhocId = `adhoc_${Date.now()}`;
  await fbPut(`adhoc_complete/${adhocId}`, {
    staffName: currentUser || "スタッフ",
    staffCode: currentStaffCode || "",
    place: resolvedPlace,
    note: (noteText || "").trim(),
    lat: Number(posLat),
    lng: Number(posLng),
    ts: Date.now()
  });

  if (alsoSavePin) {
    const saveId = String(Date.now());
    const extraObj = {
      address: resolvedPlace,
      completed: true,
      completedBy: currentUser || "スタッフ",
      completedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    };
    await fbPut(`pins/${saveId}`, {
      id: saveId,
      lat: String(posLat),
      lng: String(posLng),
      name: resolvedPlace,
      memo: `${(noteText || "").trim()}||JSON:${JSON.stringify(extraObj)}`,
      staff: currentUser || "スタッフ",
      updated: new Date().toLocaleString("ja-JP")
    });
    await fetchPins();
  }

  showLiveToast(`✅ 「${resolvedPlace}」の配達完了を店舗・管理者へ送信しました`, false, "配達完了を送信しました。");
}

// 6. 店舗・管理者から届いた新しい宅配先・位置補正の処理（ルート案内は終了せず保持）
async function applyIncomingDispatchCommand(cmd) {
  if (cmd.cmdType === "override_staff_pos") {
    const newLat = parseFloat(cmd.staffLat);
    const newLng = parseFloat(cmd.staffLng);
    if (isNaN(newLat) || isNaN(newLng)) return;
    handlePositionUpdate(newLat, newLng, userPos ? userPos.heading : 0, 0);
    pushLiveLocationToGas(newLat, newLng, 0, true);
    showLiveToast("📍 管理者により現在地ピンが修正されました", true, "現在地ピンが修正されました。");
    return;
  }

  const destLat = parseFloat(cmd.destLat);
  const destLng = parseFloat(cmd.destLng);
  const destName = cmd.destName || "指定された目的地";
  if (isNaN(destLat) || isNaN(destLng)) return;

  // MY宅配リスト（1日ごとに自動リセット）に追加
  const todayKey = new Date().toISOString().slice(0, 10);
  const myStoreKey = "rm_my_dispatch_list_v1";
  let myListData = { date: todayKey, items: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(myStoreKey) || "null");
    if (saved && saved.date === todayKey && Array.isArray(saved.items)) {
      myListData = saved;
    }
  } catch (e) {}
  myListData.items.unshift({
    id: cmd.cmdId || String(Date.now()),
    name: destName,
    lat: destLat,
    lng: destLng,
    time: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
  });
  localStorage.setItem(myStoreKey, JSON.stringify(myListData));

  // 止まれ・速度超過と同じ中央ポップアップで通知（現在のルート案内は保持）
  if (typeof showCenterWarning === "function") {
    showCenterWarning("新しい宅配先が届きました", {
      subText: `${destName}（MY宅配リストに追加しました）`,
      autoCloseMs: 6000,
      speakText: `新しい宅配先、${destName}が届きました。マイ宅配リストに追加しました。`
    });
  } else {
      showLiveToast(`📦 新しい宅配先が届きました：「${destName}」`, true);
    }
  }
  
  // ==========================================
// 通信量の月間トラッカー（1日自動リセット）
// ==========================================
const FB_USAGE_KEY = "rm_fb_dl_usage_v1";

function addFbDownloadBytes(bytes) {
  if (!bytes || bytes <= 0) return;
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  let data = { ym, bytes: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem(FB_USAGE_KEY) || "null");
    if (saved && saved.ym === ym) data = saved;
  } catch (e) {}
  data.bytes += bytes;
  try {
    localStorage.setItem(FB_USAGE_KEY, JSON.stringify(data));
  } catch (e) {}
}

function getFbDownloadBytesThisMonth() {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  try {
    const saved = JSON.parse(localStorage.getItem(FB_USAGE_KEY) || "null");
    if (saved && saved.ym === ym) return Number(saved.bytes) || 0;
  } catch (e) {}
  return 0;
}

function formatBytesJa(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// ==========================================
// 設定画面用：ステータス取得関数
// ==========================================
async function fetchSystemStatusForSettings() {
  const result = {
    gpsText: "未取得",
    serverText: "確認中...",
    serverOk: false,
    storageText: "計測中...",
    storagePct: 0,
    dlText: formatBytesJa(getFbDownloadBytesThisMonth()),
    dlPct: (getFbDownloadBytesThisMonth() / (10 * 1024 * 1024 * 1024)) * 100
  };

  // 1) GPS信号状況
  if (typeof lastGpsAccuracy === "number" && lastGpsAccuracy > 0) {
    const acc = Math.round(lastGpsAccuracy);
    result.gpsText = acc <= 15 ? `良好 (±${acc}m)` : acc <= 40 ? `普通 (±${acc}m)` : `弱い (±${acc}m)`;
  } else if (typeof currentPos !== "undefined" && currentPos) {
    result.gpsText = "取得中（精度情報なし）";
  }

  // 2) サーバー接続状態 ＋ 3) 保存容量（実測）
  try {
    const t0 = performance.now();
    const res = await fetch(`${FIREBASE_DB_URL}/.json?_t=${Date.now()}`, { cache: "no-store" });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const text = await res.text();
    const bytes = new Blob([text]).size;

    // 今回の取得分も月間カウントに加算
    addFbDownloadBytes(bytes);

    result.serverOk = true;
    result.serverText = `オンライン (${ms}ms)`;
    result.storageText = `${formatBytesJa(bytes)} / 1 GB`;
    result.storagePct = (bytes / (1024 * 1024 * 1024)) * 100;

    const dlBytes = getFbDownloadBytesThisMonth();
    result.dlText = `${formatBytesJa(dlBytes)} / 10 GB`;
    result.dlPct = (dlBytes / (10 * 1024 * 1024 * 1024)) * 100;
  } catch (e) {
    result.serverOk = false;
    result.serverText = "オフライン / 接続エラー";
    result.storageText = "取得不可";
  }

  return result;
}
