async function syncAnnotationsToGas() {
  saveAnnotationsLocal();
  window._rmGasPosting = true;
  window._rmLastGasPostAt = Date.now();
  try {
    // 図形が0件になったら、スプレッドシートの行自体を削除（delete）する
    if (!Array.isArray(mapAnnotations) || mapAnnotations.length === 0) {
      await fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({
          action: "delete",
          id: "shared_annotations_v1"
        })
      });
    } else {
      // 1件以上あるときは通常通り保存（save）する
      await fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({
          action: "save",
          id: "shared_annotations_v1",
          lat: "0",
          lng: "0",
          name: ANNOTATION_PIN_NAME,
          memo: JSON.stringify(mapAnnotations),
          staff: currentUser || "staff",
          updated: new Date().toLocaleString("ja-JP")
        })
      });
    }
  } catch (e) {
    console.error("図形同期エラー:", e);
  } finally {
    window._rmGasPosting = false;
    window._rmLastGasPostAt = Date.now();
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
  window._rmLastGasPostAt = Date.now();
  if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
    const annoPin = savedPins.find(p => p && p.name === ANNOTATION_PIN_NAME);
    if (annoPin) {
      annoPin.memo = JSON.stringify(mapAnnotations);
    }
  }
  if (pushGas && typeof syncAnnotationsToGas === "function") {
    syncAnnotationsToGas();
  }
}

   function sendOfflineStatusToGas() {
     if (!currentStaffCode || isAdminMode) return;
     const payload = JSON.stringify({
       action: "save",
       id: `live_loc_${currentStaffCode}`,
       lat: "0",
       lng: "0",
       name: `${LIVE_LOCATION_PREFIX}${currentStaffCode}`,
       memo: JSON.stringify({
         online: false,
         staffName: currentUser || "",
         staffCode: currentStaffCode,
         ts: 0
       }),
       staff: currentUser || "",
       updated: new Date().toLocaleString("ja-JP")
     });
     try {
       if (navigator.sendBeacon) {
         navigator.sendBeacon(GAS_URL, new Blob([payload], { type: "text/plain;charset=UTF-8" }));
       } else {
         fetch(GAS_URL, { method: "POST", body: payload, keepalive: true });
       }
     } catch (e) {}
   }

   async function pushLiveLocationToGas(lat, lng, speedKmh, forceImmediate = false) {
     if (!currentUser || !currentStaffCode || isAdminMode) return;
     if (document.visibilityState === "hidden") return;
     if (!forceImmediate && Date.now() - lastLocationPushTime < 8000) return;
     lastLocationPushTime = Date.now();
     try {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `live_loc_${currentStaffCode}`,
           lat: String(lat),
           lng: String(lng),
           name: `${LIVE_LOCATION_PREFIX}${currentStaffCode}`,
           memo: JSON.stringify({
             online: true,
             staffName: currentUser,
             staffCode: currentStaffCode,
             speedKmh: speedKmh || 0,
             isNavigating: isNavigating,
             destName: navDestination ? navDestination.name : "",
             destLat: navDestination ? navDestination.lat : null,
             destLng: navDestination ? navDestination.lng : null,
             updatedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
             ts: Date.now()
           }),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
     } catch (e) {}
   }

   async function fetchPins(isBackgroundSync = false) {
  if (window._rmGasPosting && isBackgroundSync) return;
  if (window._rmLastGasPostAt && isBackgroundSync && Date.now() - window._rmLastGasPostAt < 10000) return;
  try {
    const res = await fetch(`${GAS_URL}?_t=${Date.now()}`, { cache: "no-store" });
    const fetched = await res.json();
    const rawArray = Array.isArray(fetched)
      ? fetched
      : (fetched && Array.isArray(fetched.pins) ? fetched.pins : (fetched && Array.isArray(fetched.data) ? fetched.data : []));
    const rawList = rawArray;
// ★ B列(lat)とC列(lng)が両方「0」の不要な行を自動で見つけてスプレッドシートから削除
    rawList.forEach(p => {
      const latNum = parseFloat(p.lat);
      const lngNum = parseFloat(p.lng);
      const isZeroCoord = (latNum === 0 && lngNum === 0);
      // 共有データの器（図形まとめ・住宅スタンプまとめ）だけは除外して、それ以外の「座標0のゴミ行」を消す
      const isSharedContainer = (
        p.id === "shared_annotations_v1" ||
        p.id === "shared_jutaku_stamps_v1" ||
        p.name === ANNOTATION_PIN_NAME ||
        p.name === JUTAKU_STAMP_PIN_NAME
      );
      if (isZeroCoord && !isSharedContainer && p.id) {
        fetch(GAS_URL, {
          method: "POST",
          body: JSON.stringify({ action: "delete", id: String(p.id) })
        }).catch(() => {});
      }
    });
        // 1) 共有カスタム道路・標識・お絵描き図形（スプレッドシートが0なら画面も0にする）
       const annoRows = rawList.filter(p => p.name === ANNOTATION_PIN_NAME);
       const sharedAnnoRow = annoRows.length > 0 ? annoRows[annoRows.length - 1] : null;
       if (sharedAnnoRow) {
         try {
           const rawMemo = String(sharedAnnoRow.memo || "").trim();
           const parsed = rawMemo ? JSON.parse(rawMemo) : [];
           if (Array.isArray(parsed)) {
             mapAnnotations = parsed;
             convertLegacyBlueBuildings();
             saveAnnotationsLocal();
             renderAnnotations();
           }
         } catch (e) {}
       } else {
         mapAnnotations = [];
         saveAnnotationsLocal();
         renderAnnotations();
       }

       // 1.5) 共有住宅地図・番地スタンプの同期（スプレッドシートが0なら画面も0にする）
       const stampRows = rawList.filter(p => p.name === JUTAKU_STAMP_PIN_NAME || p.id === "shared_jutaku_stamps_v1");
       const sharedStampRow = stampRows.length > 0 ? stampRows[stampRows.length - 1] : null;
       if (sharedStampRow) {
         try {
           const rawStampMemo = String(sharedStampRow.memo || "").trim();
           const parsedStamps = rawStampMemo ? JSON.parse(rawStampMemo) : [];
           if (Array.isArray(parsedStamps) && typeof window.rmApplySharedJutakuStamps === "function") {
             window.rmApplySharedJutakuStamps(parsedStamps);
           }
         } catch (e) {}
       } else if (typeof window.rmApplySharedJutakuStamps === "function") {
         window.rmApplySharedJutakuStamps([]);
       }

       // 2) リスト外完了通知の受信チェック（管理者側）
       const currentAdhocIds = new Set();
       rawList.forEach(p => {
         if (p.name && p.name.startsWith(ADHOC_COMPLETE_PREFIX)) {
           const aid = String(p.id);
           currentAdhocIds.add(aid);
           if (isAdminMode && knownAdhocCompleteIds !== null && !knownAdhocCompleteIds.has(aid)) {
             try {
               const info = JSON.parse(p.memo || "{}");
               if (info.staffName !== currentUser && (Date.now() - (info.ts || 0) < 300000)) {
                 const who = info.staffName || p.staff || "スタッフ";
                 const where = info.place || "リスト外の配達先";
                 const notePart = info.note ? `（${info.note}）` : "";
                 showLiveToast(
                   `✅ 【リスト外】${who}さんが「${where}」${notePart}の配達を完了しました`,
                   false,
                   `${who}さんがリスト外の配達先、${where}の配達を完了しました`
                 );
               }
             } catch (e) {}
           }
         }
       });
       knownAdhocCompleteIds = currentAdhocIds;

       // 3) 管理者からの行き先変更（転送）または現在地補正指令の受信チェック
       if (!isAdminMode && currentStaffCode) {
         const myCmdRows = rawList.filter(p => p.name === `${DISPATCH_CMD_PREFIX}${currentStaffCode}`);
         const latestCmdRow = myCmdRows.length > 0 ? myCmdRows[myCmdRows.length - 1] : null;
         if (latestCmdRow && latestCmdRow.memo) {
           try {
             const cmd = JSON.parse(latestCmdRow.memo);
             if (cmd.cmdId && cmd.cmdId !== lastAppliedDispatchId && (Date.now() - (cmd.ts || 0) < 300000)) {
               lastAppliedDispatchId = cmd.cmdId;
               localStorage.setItem("routeMemoLastDispatchId", cmd.cmdId);
               await applyIncomingDispatchCommand(cmd);
             }
           } catch (e) {}
         }
       }

       // 4) スタッフ現在地・向かっている目的地データ（ログイン中・45秒以内の更新のみ表示）
       const liveMap = new Map();
       rawList.forEach(p => {
         if (p.name && p.name.startsWith(LIVE_LOCATION_PREFIX)) {
           liveMap.set(p.name, p);
         }
       });
       liveStaffLocations = [];
       liveMap.forEach((row) => {
         try {
           const info = JSON.parse(row.memo || "{}");
           const lat = parseFloat(row.lat);
           const lng = parseFloat(row.lng);
           const isOnline = info.online !== false && info.ts && (Date.now() - Number(info.ts) <= 45000);
           if (isOnline && !isNaN(lat) && !isNaN(lng) && (lat !== 0 || lng !== 0) && info.staffCode !== currentStaffCode) {
             liveStaffLocations.push({
               lat,
               lng,
               staffName: info.staffName || row.staff || "スタッフ",
               staffCode: info.staffCode || "",
               speedKmh: info.speedKmh || 0,
               isNavigating: Boolean(info.isNavigating),
               destName: info.destName || "",
               destLat: info.destLat || null,
               destLng: info.destLng || null,
               updatedAt: info.updatedAt || row.updated || ""
             });
           }
         } catch (e) {}
       });
       renderLiveStaffMarkers();
       if (isAdminMode && document.getElementById("staffLiveSheet").style.display === "block") {
         renderStaffLiveListContent();
       }
       if (isAdminMode && watchedStaffCode) {
         const stillOnline = liveStaffLocations.some(s => s.staffCode === watchedStaffCode);
         if (!stillOnline) {
           stopAdminStaffWatch();
           showLiveToast("ℹ️ 監視中のスタッフがアプリを閉じたため監視を終了しました");
         } else {
           updateAdminWatchedStaffView();
         }
       }

      // 5) 配達ピン ＆ 検索辞書
       const allDataRows = rawList.filter(p =>
         p.name !== ANNOTATION_PIN_NAME &&
         p.name !== JUTAKU_STAMP_PIN_NAME &&
         !(p.name && p.name.startsWith(LIVE_LOCATION_PREFIX)) &&
         !(p.name && p.name.startsWith(DISPATCH_CMD_PREFIX)) &&
         !(p.name && p.name.startsWith(ADHOC_COMPLETE_PREFIX))
       );
       searchDictPins = [];
       savedPins = [];
       const currentCompletedIds = new Set();
       const currentActiveIds = new Set();
       let newlyArrivedOrders = [];

       allDataRows.forEach(p => {
         const meta = parsePinExtra(p.memo);
         if (meta.isSearchDict) {
           searchDictPins.push(p);
         } else {
           savedPins.push(p);
           const pid = String(p.id);
           currentActiveIds.add(pid);

           if (knownActivePinIds !== null && !knownActivePinIds.has(pid) && !meta.completed) {
             if (p.staff !== currentUser) {
               newlyArrivedOrders.push({ pin: p, meta });
             }
           }

           if (meta.completed) {
             currentCompletedIds.add(pid);
             if (isAdminMode && knownCompletedPinIds !== null && !knownCompletedPinIds.has(pid)) {
               const who = meta.completedBy || "スタッフ";
               const where = p.name || meta.address || "配達先";
               showLiveToast(`✅ ${who}さんが「${where}」の配達を完了しました`, false, `${who}さんが${where}の配達を完了しました`);
             }
           }
         }
       });

       if (newlyArrivedOrders.length > 0) {
         const latest = newlyArrivedOrders[newlyArrivedOrders.length - 1];
         const where = latest.pin.name || latest.meta.address || "新規配達先";
         const whoTag = latest.meta.assignee ? `【担当: ${latest.meta.assignee}】` : "【担当: 全員】";
         showLiveToast(
           `📦 新しい配達依頼が入りました ${whoTag} ${where}`,
           true,
           `新しい配達依頼が入りました。${latest.meta.assignee ? latest.meta.assignee + "さん担当、" : ""}${where}です。`
         );
       }

       knownActivePinIds = currentActiveIds;
       knownCompletedPinIds = currentCompletedIds;
       document.getElementById("pinCount").textContent = savedPins.length;
       renderPinsOnMap();
     } catch (e) {
       if (!isBackgroundSync) console.error("データ取得失敗:", e);
     }
   }

   async function sendAdhocCompletionNotification(placeName, noteText, lat, lng, alsoSavePin) {
     const posLat = lat || (userPos ? userPos.lat : (map ? map.getCenter().lat : 42.902));
     const posLng = lng || (userPos ? userPos.lng : (map ? map.getCenter().lng : 140.758));
     const resolvedPlace = (placeName || "").trim() ||
       (navDestination && navDestination.name) ||
       lastSearchedAddress ||
       `リスト外の配達先 (${Number(posLat).toFixed(4)}, ${Number(posLng).toFixed(4)})`;

     closeSheets();
     clearTargetFlag();

     const adhocId = `adhoc_${Date.now()}`;
     await fetch(GAS_URL, {
       method: "POST",
       body: JSON.stringify({
         action: "save",
         id: adhocId,
         lat: String(posLat),
         lng: String(posLng),
         name: `${ADHOC_COMPLETE_PREFIX}${adhocId}`,
         memo: JSON.stringify({
           staffName: currentUser || "スタッフ",
           staffCode: currentStaffCode || "",
           place: resolvedPlace,
           note: (noteText || "").trim(),
           ts: Date.now()
         }),
         staff: currentUser || "スタッフ",
         updated: new Date().toLocaleString("ja-JP")
       })
     });

      if (alsoSavePin) {
       const normPlace = resolvedPlace.replace(/\s+/g, "").trim();
       const existingCompleted = savedPins.find(p => {
         const m = parsePinExtra(p.memo);
         return m.completed && String(p.name || "").replace(/\s+/g, "").trim() === normPlace;
       });
       const saveId = existingCompleted ? existingCompleted.id : String(Date.now());

       const extraObj = {
         address: resolvedPlace,
         completed: true,
         completedBy: currentUser || "スタッフ",
         completedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
       };
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: saveId,
           lat: String(posLat),
           lng: String(posLng),
           name: resolvedPlace,
           memo: `${(noteText || "").trim()}||JSON:${JSON.stringify(extraObj)}`,
           staff: currentUser || "スタッフ",
           updated: new Date().toLocaleString("ja-JP")
         })
       });
       await fetchPins();
     }

     showLiveToast(`✅ 「${resolvedPlace}」の配達完了を管理者へ送信しました`, false, "配達完了を管理者へ送信しました。");
   }

   async function applyIncomingDispatchCommand(cmd) {
     if (cmd.cmdType === "override_staff_pos") {
       const newLat = parseFloat(cmd.staffLat);
       const newLng = parseFloat(cmd.staffLng);
       if (isNaN(newLat) || isNaN(newLng)) return;
       handlePositionUpdate(newLat, newLng, userPos ? userPos.heading : 0, 0);
       pushLiveLocationToGas(newLat, newLng, 0, true);
       showLiveToast("📍 管理者により現在地ピンが修正されました", true, "管理者により現在地ピンが修正されました。");
       if (isNavigating && navDestination) {
         await calculateRoute(newLat, newLng, navDestination.lat, navDestination.lng);
       }
       return;
     }

     const destLat = parseFloat(cmd.destLat);
     const destLng = parseFloat(cmd.destLng);
     const destName = cmd.destName || "管理者指定の目的地";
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

     // 止まれ・速度超過と同じ中央ポップアップで通知（現在のルート案内は終了せず保持）
     if (typeof showCenterWarning === "function") {
       showCenterWarning("新しい宅配先が届きました", {
         subText: `${destName}（MY宅配リストに追加しました）`,
         autoCloseMs: 6000,
         speakText: `新しい宅配先、${destName}が届きました。マイ宅配リストに追加しました。`
       });
     } else {
       showLiveToast(
         `📦 新しい宅配先が届きました：「${destName}」（MY宅配リストに追加）`,
         true,
         `新しい宅配先、${destName}が届きました。マイ宅配リストに追加しました。`
       );
     }
   }
