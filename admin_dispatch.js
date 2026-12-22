// === 元の行番号: 5122 〜 5414 行目 ===
    if (id !== undefined && id !== null && String(id) !== "") {
      _deletedPinBlockMap.set(String(id), Date.now());
    }
  }

  function sendPinDeleteToGas(id) {
    if (!id || typeof GAS_URL === "undefined") return;
    markPinDeletedLocally(id);
    window._rmGasPosting = true;
    window._rmLastGasPostAt = Date.now();
    fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "delete", id: String(id) })
    })
      .then((res) => res.text())
      .then((txt) => console.log("[GAS delete応答]", txt))
      .catch((err) => {
        console.error("[GAS delete失敗]", err);
        if (typeof showLiveToast === "function") showLiveToast("⚠️ ドライブへの削除反映に失敗しました");
      })
      .finally(() => {
        window._rmLastGasPostAt = Date.now();
        window._rmGasPosting = false;
      });
  }

  function syncAllPinViews(syncAnnos = false) {
    if (typeof renderPinsOnMap === "function") renderPinsOnMap();
    const countEl = document.getElementById("pinCount");
    if (countEl && typeof savedPins !== "undefined") countEl.textContent = savedPins.length;
    if (typeof renderAnnotations === "function") renderAnnotations();
    if (syncAnnos && typeof syncAnnotationsToGas === "function") {
      window._lastAnnoSaveTs = Date.now();
      syncAnnotationsToGas();
    }
  }

  function deletePinByRef(uidOrId, fallbackName) {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return false;
    ensurePinUids();
    let idx = savedPins.findIndex(p => p && (
      (uidOrId && (String(p._rmUid) === String(uidOrId) || String(p.id) === String(uidOrId)))
    ));
    if (idx < 0 && fallbackName) {
      idx = savedPins.findIndex(p => p && !String(p.name || "").startsWith("__") && String(p.name).trim() === String(fallbackName).trim());
    }
    if (idx >= 0) {
      const removed = savedPins.splice(idx, 1)[0];
      if (removed && removed.id) sendPinDeleteToGas(removed.id);
      syncAllPinViews(false);
      return true;
    }
    return false;
  }

  function deleteAllDeliveryPins(onlyCompleted) {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return 0;
    const before = savedPins.length;
    for (let i = savedPins.length - 1; i >= 0; i--) {
      const p = savedPins[i];
      if (!p || String(p.name || "").startsWith("__")) continue;
      if (onlyCompleted) {
        const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
        if (!m.completed && !String(p.memo || "").includes("[DONE]")) continue;
      }
      const removed = savedPins.splice(i, 1)[0];
      if (removed && removed.id) sendPinDeleteToGas(removed.id);
    }
    const removedCount = before - savedPins.length;
    if (removedCount > 0) {
      syncAllPinViews(false);
    }
    return removedCount;
  }

  function getItemSampleCoords(item) {
    if (!item || typeof item !== "object") return [];
    const pts = [];
    const lng = item.lng ?? item.lon ?? item.longitude;
    const lat = item.lat ?? item.latitude;
    if (typeof lng === "number" && typeof lat === "number") pts.push([lng, lat]);
    if (Array.isArray(item.coord) && item.coord.length >= 2) pts.push([Number(item.coord[0]), Number(item.coord[1])]);
    if (Array.isArray(item.center) && item.center.length >= 2) pts.push([Number(item.center[0]), Number(item.center[1])]);
    if (Array.isArray(item.coords)) {
      item.coords.forEach(c => {
        if (Array.isArray(c) && c.length >= 2) pts.push([Number(c[0]), Number(c[1])]);
        else if (c && typeof c === "object" && typeof c.lng === "number") pts.push([c.lng, c.lat]);
      });
    }
    if (Array.isArray(item.points)) {
      item.points.forEach(c => {
        if (Array.isArray(c) && c.length >= 2) pts.push([Number(c[0]), Number(c[1])]);
      });
    }
    if (item.geometry && Array.isArray(item.geometry.coordinates)) {
      const flat = item.geometry.coordinates.flat(2);
      for (let i = 0; i + 1 < flat.length; i += 2) {
        if (typeof flat[i] === "number" && typeof flat[i + 1] === "number") {
          pts.push([flat[i], flat[i + 1]]);
        }
      }
    }
    if (pts.length > 1) {
      let sx = 0, sy = 0;
      pts.forEach(p => { sx += p[0]; sy += p[1]; });
      pts.push([sx / pts.length, sy / pts.length]);
    }
    return pts;
  }

  function eraseItemAtScreenPoint(point, lngLat) {
    if (typeof map === "undefined" || !map) return false;
    const tapPt = point || map.project([lngLat.lng, lngLat.lat]);
    let removedSomething = false;

    // 1. 住宅地図 文字スタンプ
    let nearStampIdx = -1;
    let minStampPx = 44;
    jutakuBuildings.forEach((b, i) => {
      const pt = map.project([b.lng, b.lat]);
      const d = Math.hypot(pt.x - tapPt.x, pt.y - tapPt.y);
      if (d < minStampPx) { minStampPx = d; nearStampIdx = i; }
    });
    if (nearStampIdx >= 0) {
      const removed = jutakuBuildings.splice(nearStampIdx, 1)[0];
      saveJutakuStamps();
      renderJutakuStampElements();
      if (typeof showLiveToast === "function") showLiveToast(`🗑 文字スタンプ「${removed.name || removed.banchi}」を削除しました`);
      return true;
    }

    // 2. 登録済み配達ピン
    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      ensurePinUids();
      let hitPin = null;
      let bestPinPx = 46;
      savedPins.forEach(p => {
        if (!p || String(p.name || "").startsWith("__")) return;
        const lng = p.lng ?? p.lon;
        const lat = p.lat;
        if (typeof lng === "number" && typeof lat === "number") {
          const pt = map.project([lng, lat]);
          const d = Math.hypot(pt.x - tapPt.x, pt.y - tapPt.y);
          if (d < bestPinPx) { bestPinPx = d; hitPin = p; }
        }
      });
      if (hitPin) {
        deletePinByRef(hitPin._rmUid, hitPin.name);
        if (typeof showLiveToast === "function") showLiveToast(`🗑 「${hitPin.name}」を削除しました`);
        return true;
      }

      // 3. 付箋・建物・標識・道路・速度ゾーン（mapAnnotations）
      if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
        let hitIdx = -1;
        let bestPx = 54;
        mapAnnotations.forEach((item, idx) => {
          const pts = getItemSampleCoords(item);
          pts.forEach(c => {
            const pt = map.project(c);
            const d = Math.hypot(pt.x - tapPt.x, pt.y - tapPt.y);
            if (d < bestPx) { bestPx = d; hitIdx = idx; }
          });
        });
        if (hitIdx >= 0) {
          mapAnnotations.splice(hitIdx, 1);
          syncAllPinViews(true);
          removedSomething = true;
        }
      }
    }

    // 4. DOMマーカー（標識・付箋・ピンマーカー等）
    document.querySelectorAll(".maplibregl-marker").forEach(mk => {
      const rect = mk.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (Math.hypot(cx - tapPt.x, cy - tapPt.y) < 44) {
        mk.remove();
        removedSomething = true;
      }
    });

  // 5. MapLibreレイヤー上のカスタム建物・付箋・アイコン（queryRenderedFeatures）
    if (!removedSomething && typeof map.queryRenderedFeatures === "function") {
      const bbox = [[tapPt.x - 16, tapPt.y - 16], [tapPt.x + 16, tapPt.y + 16]];
      const feats = map.queryRenderedFeatures(bbox) || [];
      const customFeat = feats.find(f => f && f.layer && /custom|anno|sticky|speed|sign|building|stamp|pin/i.test(f.layer.id));
      if (customFeat && typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
        const fId = customFeat.properties && (customFeat.properties.id || customFeat.properties._id);
        for (const p of savedPins) {
          if (!p || !p.name || !String(p.name || "").startsWith("__")) continue;
          try {
            const arr = JSON.parse(p.memo || "[]");
            if (Array.isArray(arr) && arr.length > 0) {
              const beforeLen = arr.length;
              const filtered = fId !== undefined
                ? arr.filter(x => String(x.id) !== String(fId))
                : arr;
              if (filtered.length < beforeLen) {
                p.memo = JSON.stringify(filtered);
                syncAllPinViews();
                removedSomething = true;
                break;
              }
            }
          } catch (e) {}
        }
      }
    }

    if (removedSomething && typeof showLiveToast === "function") {
      showLiveToast("🗑 タップしたピン・建物・付箋・標識を削除しました");
    }
    return removedSomething;
  }
  /* =========================================================
     既存シート（ピン詳細・配達リスト）への削除ボタン自動注入
     ========================================================= */
  function injectDeleteControlsToSheets() {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return;
    ensurePinUids();

    // A. ピン詳細シートの「閉じる」横に「🗑 削除」注入
    const allBtns = Array.from(document.querySelectorAll("button"));
    const closeBtn = allBtns.find(b => b.textContent.trim() === "閉じる" && b.offsetParent !== null);
    if (closeBtn) {
      const btnRow = closeBtn.parentElement;
      if (btnRow && !btnRow.querySelector(".rm-pin-sheet-del-btn")) {
        const sheetRoot = btnRow.closest(".modal-sheet, [id*='Sheet'], [id*='Modal'], div[style*='fixed']") || btnRow.parentElement;
        const sheetText = sheetRoot ? sheetRoot.textContent : "";
        const matchedPin = savedPins.find(p => p && !String(p.name || "").startsWith("__") && p.name && sheetText.includes(p.name));
        if (matchedPin) {
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "rm-pin-sheet-del-btn";
          delBtn.textContent = "🗑 削除";
          delBtn.style.cssText = "border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:10px 12px;font-size:13px;font-weight:900;cursor:pointer;white-space:nowrap;";
          delBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (confirm(`「${matchedPin.name}」を削除しますか？`)) {
              deletePinByRef(matchedPin._rmUid, matchedPin.name);
              closeBtn.click();
              if (typeof showLiveToast === "function") showLiveToast(`🗑 「${matchedPin.name}」を削除しました`);
            }
          });
          btnRow.insertBefore(delBtn, closeBtn.nextSibling);
        }
      }
    }

    // B. 「配達リスト」シートへの全消去ボタン＆各行の個別削除ボタン注入
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, div, span"));
    const listTitleEl = headings.find(el => {
      if (el.offsetParent === null || el.children.length > 0) return false;
      const t = el.textContent.trim();
      return t === "配達リスト" || t.startsWith("配達リスト（") || t === "配達状況一覧";
    });

 　　if (listTitleEl) {
      const sheetContainer = listTitleEl.closest(".modal-sheet, [id*='Sheet'], [id*='Modal'], div[style*='fixed']") || listTitleEl.parentElement.parentElement;
      if (sheetContainer) {
        const naviBtns = Array.from(sheetContainer.querySelectorAll("button")).filter(b => b.textContent.includes("ナビ"));
        const normalPins = savedPins.filter(p => p && !String(p.name || "").startsWith("__"));

        naviBtns.forEach((navBtn, rowIdx) => {
          const rowEl = navBtn.closest("div[style*='flex'], li, .pin-item, .list-item") || navBtn.parentElement;
          if (!rowEl || rowEl.querySelector(".rm-list-item-del-btn")) return;

          const rowTxt = rowEl.textContent || "";
          const numMatch = rowTxt.match(/^\s*(\d+)\./);
          const pinIdx = numMatch ? (Number(numMatch[1]) - 1) : rowIdx;
          const targetPin = normalPins[pinIdx] || normalPins.find(p => p.name && rowTxt.includes(p.name));

          const rowDelBtn = document.createElement("button");
          rowDelBtn.type = "button";
          rowDelBtn.className = "rm-list-item-del-btn";
          rowDelBtn.textContent = "🗑";
          rowDelBtn.title = "この項目を削除";
          rowDelBtn.style.cssText = "margin-left:6px;border:none;background:#fee2e2;color:#dc2626;border-radius:999px;width:30px;height:30px;font-size:13px;font-weight:900;cursor:pointer;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;";
          rowDelBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const label = targetPin ? targetPin.name : "この項目";
            if (!confirm(`「${label}」をリストから削除しますか？`)) return;
            if (targetPin) {
              deletePinByRef(targetPin._rmUid, targetPin.name);
            } else {
              deletePinByRef(null, rowTxt.replace(/^\s*\d+\.\s*/, "").replace(/全員.*$/, "").trim());
            }
            rowEl.remove();
            if (typeof showLiveToast === "function") showLiveToast(`🗑 「${label}」を削除しました`);
          });