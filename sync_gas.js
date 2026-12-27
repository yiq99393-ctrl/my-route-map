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
// 1回だけ移行用（番地スタンプ ＋ 建物・図形・道路・スピード設定）
// 移行完了後はこのブロックごと削除してOKです
// ==========================================
(function addOneShotMigrateButton() {
  if (document.getElementById("rmOneShotMigrateBtn")) return;
  const btn = document.createElement("button");
  btn.id = "rmOneShotMigrateBtn";
  btn.textContent = "GAS→Firebase 移行";
  btn.style.cssText = [
    "position:fixed",
    "top:14px",
    "left:50%",
    "transform:translateX(-50%)",
    "z-index:99999",
    "padding:10px 18px",
    "background:#1976d2",
    "color:#fff",
    "font-size:14px",
    "font-weight:bold",
    "border:none",
    "border-radius:999px",
    "box-shadow:0 4px 12px rgba(0,0,0,0.3)",
    "cursor:pointer"
  ].join(";");

  btn.onclick = async () => {
    if (!confirm("GASから「番地スタンプ」「建物・図形・道路・スピード設定」をFirebaseへ移行しますか？")) return;
    btn.disabled = true;
    btn.textContent = "移行中...";
    try {
      if (typeof GAS_URL === "undefined" || typeof fbPut !== "function") {
        throw new Error("GAS_URL または fbPut が見つかりません");
      }

      const res = await fetch(`${GAS_URL}?_t=${Date.now()}`, { cache: "no-store" });
      const rawList = await res.json();
      if (!Array.isArray(rawList)) {
        throw new Error("GASからのデータ取得に失敗しました");
      }

      let annoCount = 0;
      let stampCount = 0;

      for (const p of rawList) {
        if (!p || !p.id) continue;
        const idStr = String(p.id);
        const nameStr = String(p.name || "");

        // 1) 建物・図形・道路・スピード設定（速度区間）・付箋・標識
        if (idStr === "shared_annotations_v1" || nameStr === "shared_annotations_v1") {
          const arr = JSON.parse(p.memo || "[]");
          if (Array.isArray(arr) && arr.length > 0) {
            await fbPut("shared_annotations_v1", arr);
            annoCount = arr.length;
          }
          continue;
        }

        // 2) 住宅地図の番地スタンプ
        if (idStr === "shared_jutaku_stamps_v1" || nameStr === "shared_jutaku_stamps_v1") {
          const arr = JSON.parse(p.memo || "[]");
          if (Array.isArray(arr) && arr.length > 0) {
            await fbPut("shared_jutaku_stamps_v1", arr);
            stampCount = arr.length;
          }
          continue;
        }
      }

      // 画面にもすぐ反映させる
      if (typeof fetchPins === "function") await fetchPins();

      alert(`✅ 移行完了！\n建物・道路・図形・スピード設定: ${annoCount}件\n番地スタンプ: ${stampCount}件`);
      btn.remove();
    } catch (e) {
      alert("⚠️ 移行エラー: " + (e && e.message ? e.message : e));
      btn.disabled = false;
      btn.textContent = "GAS→Firebase 移行";
    }
  };

  if (document.body) {
    document.body.appendChild(btn);
  } else {
    window.addEventListener("DOMContentLoaded", () => document.body.appendChild(btn));
  }
})();