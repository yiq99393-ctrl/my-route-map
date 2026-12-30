   function buildStaffSelectOptionsHtml() {
     const onlineCodes = new Set(liveStaffLocations.map(s => String(s.staffCode)));
     let html = `<option value="">-- 転送先スタッフを選択 --</option>`;
     Object.entries(STAFF_LIST).forEach(([code, info]) => {
       if (info.isAdmin) return;
       const statusLabel = onlineCodes.has(code) ? "🟢 稼働中" : "⚪ 待機";
       html += `<option value="${code}">${escapeHtml(info.name)}（${statusLabel}）</option>`;
     });
     return html;
   }

   function renderLiveStaffMarkers() {
     liveStaffMarkers.forEach(m => m.remove());
     liveStaffMarkers = [];
     document.getElementById("liveStaffCount").textContent = liveStaffLocations.length;
     if ((!isAdminMode && !isStoreMode) || !map) return;

     liveStaffLocations.forEach(st => {
       const el = document.createElement("div");
       el.className = "staff-live-marker" + (st.staffCode === watchedStaffCode ? " selected" : "");
       el.textContent = `🚚 ${st.staffName}${st.destName ? ` → ${st.destName}` : ""}`;
       el.addEventListener("click", (e) => {
         e.stopPropagation();
         startAdminStaffWatch(st.staffCode);
       });
       const marker = new maplibregl.Marker({ element: el, draggable: true })
         .setLngLat([st.lng, st.lat])
         .addTo(map);

       marker.on("dragend", () => {
         const p = marker.getLngLat();
         sendStaffLocationOverride(st.staffCode, p.lat, p.lng);
       });

       liveStaffMarkers.push(marker);
     });
   }

   function renderStaffLiveListContent() {
     const container = document.getElementById("staffLiveListContainer");
     container.innerHTML = "";
     if (!liveStaffLocations.length) {
       container.innerHTML = `<div style="padding:16px; color:#64748b; text-align:center; font-weight:700;">現在ログイン中の配達スタッフはいません</div>`;
     } else {
       liveStaffLocations.forEach(st => {
         const div = document.createElement("div");
         div.style.cssText = "padding:12px; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;";
         div.innerHTML = `
          <div style="flex:1;">
            <div style="font-weight:900; font-size:15px;">🚚 ${escapeHtml(st.staffName)}（${escapeHtml(st.speedKmh)} km/h）</div>
            <div style="font-size:12px; color:#0284c7; font-weight:800;">${st.destName ? `📍 向かう先: ${escapeHtml(st.destName)}` : "待機中（目的地未設定）"}</div>
            <div style="font-size:11px; color:#64748b;">最終更新: ${escapeHtml(st.updatedAt)}</div>
          </div>
          <button class="solid-teal-btn" style="padding:8px 12px; font-size:12px;">ルート監視・変更</button>
        `;
         div.querySelector("button").onclick = () => {
           closeSheets();
           startAdminStaffWatch(st.staffCode);
         };
         container.appendChild(div);
       });
     }
   }

   function openStaffLiveSheet() {
     closeSheets();
     renderStaffLiveListContent();
     document.getElementById("staffLiveSheet").style.display = "block";
   }

   function resetAdminPickButtonsUI() {
     adminPickMode = "none";
     const posBtn = document.getElementById("toggleStaffPosPickBtn");
     const destBtn = document.getElementById("toggleTransferPickBtn");
     posBtn.textContent = "📍 スタッフ位置修正";
     posBtn.style.background = "#0d9488";
     destBtn.textContent = "🎯 行き先変更(転送)";
     destBtn.style.background = "#0284c7";
   }

   function startAdminStaffWatch(staffCode) {
     watchedStaffCode = staffCode;
     resetAdminPickButtonsUI();
     lastWatchedRouteKey = "";
     document.getElementById("adminTransferStatusText").style.display = "none";
     document.getElementById("adminDispatchControlBar").style.display = "flex";
     renderLiveStaffMarkers();
     updateAdminWatchedStaffView(true);
   }

   function stopAdminStaffWatch() {
     watchedStaffCode = null;
     resetAdminPickButtonsUI();
     lastWatchedRouteKey = "";
     document.getElementById("adminDispatchControlBar").style.display = "none";
     if (watchedStaffDestMarker) { watchedStaffDestMarker.remove(); watchedStaffDestMarker = null; }
     if (map && map.getSource("staff-watch-route")) {
       map.getSource("staff-watch-route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
     }
     renderLiveStaffMarkers();
   }

         async function sendRouteTransferToStaff(targetStaffCode, destLat, destLng, destName) {
     const st = liveStaffLocations.find(s => s.staffCode === targetStaffCode);
     const staffLabel = st ? st.staffName : targetStaffCode;
     resetAdminPickButtonsUI();

     // ★ 配達時間の入力（キャンセルで転送中止、空欄のままOKでも送信可）
     const inputTime = prompt(`「${destName}」の配達時間（任意）\n例：18:30 / 19:00頃 / 至急\n※空欄のままOKでも送信できます`, "");
     if (inputTime === null) return;
     const deliveryTime = inputTime.trim();

     const statusEl = document.getElementById("adminTransferStatusText");
     statusEl.textContent = `📡 ${staffLabel}さんへ「${destName}」を転送中です...`;
     statusEl.style.display = "block";

     const cmdPayload = {
       cmdId: `cmd_${Date.now()}`,
       cmdType: "transfer_dest",
       targetStaffCode,
       destLat,
       destLng,
       destName,
       deliveryTime,
       ts: Date.now()
     };

     try {
       await fbPut(`dispatch_cmd/${targetStaffCode}`, cmdPayload);

       if (st) {
         st.destLat = destLat;
         st.destLng = destLng;
         st.destName = destName;
         lastWatchedRouteKey = "";
         updateAdminWatchedStaffView(true);
       }

       const timeLabel = deliveryTime ? `（時間：${deliveryTime}）` : "";
       statusEl.textContent = `✅ ${staffLabel}さんへ「${destName}」${timeLabel}を転送しました`;
       setTimeout(() => { statusEl.style.display = "none"; }, 5000);
     } catch (e) {
       statusEl.textContent = "⚠️ 転送に失敗しました。通信を確認してください";
     }
   }
   
   async function updateAdminWatchedStaffView(fitMap = false) {
     if (!watchedStaffCode || !map) return;
     const st = liveStaffLocations.find(s => s.staffCode === watchedStaffCode);
     if (!st) return;

     document.getElementById("adminWatchTitle").textContent = `🚚 ${st.staffName} さんの現在地・ルート`;
     document.getElementById("adminWatchSubText").textContent = st.destName
       ? `📍 向かう先: ${st.destName}（${st.speedKmh} km/h）`
       : `待機中・フリー走行（${st.speedKmh} km/h）`;

     if (watchedStaffDestMarker) { watchedStaffDestMarker.remove(); watchedStaffDestMarker = null; }

     if (st.destLat && st.destLng) {
       const dEl = document.createElement("div");
       dEl.className = "staff-dest-target-marker";
       dEl.textContent = `🎯 ${st.staffName}の行き先: ${st.destName || "目的地"}`;
       watchedStaffDestMarker = new maplibregl.Marker({ element: dEl, anchor: "bottom" })
         .setLngLat([st.destLng, st.destLat])
         .addTo(map);

       const routeKey = `${st.lat.toFixed(4)},${st.lng.toFixed(4)}->${st.destLat},${st.destLng}`;
       if (routeKey !== lastWatchedRouteKey) {
         lastWatchedRouteKey = routeKey;
         try {
           const url = `https://router.project-osrm.org/route/v1/driving/${st.lng},${st.lat};${st.destLng},${st.destLat}?overview=full&geometries=geojson`;
           const res = await fetch(url);
           const data = await res.json();
           if (data.routes && data.routes.length && map.getSource("staff-watch-route")) {
             map.getSource("staff-watch-route").setData({ type: "Feature", geometry: data.routes[0].geometry });
           }
         } catch (e) {}
       }

       if (fitMap) {
         const bounds = new maplibregl.LngLatBounds([st.lng, st.lat], [st.lng, st.lat]).extend([st.destLng, st.destLat]);
         map.fitBounds(bounds, { padding: { top: 150, bottom: 160, left: 50, right: 60 }, duration: 600 });
       }
     } else {
       if (map.getSource("staff-watch-route")) {
         map.getSource("staff-watch-route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
       }
       if (fitMap) {
         map.flyTo({ center: [st.lng, st.lat], zoom: 16.5 });
       }
     }
   }

// =========================================================
// PC横画面専用：指令センター（右40%・4分割パネル）
// =========================================================
(function initDispatchCommandCenter() {
  const CSS_ID = "rm-dispatch-center-css";
  const PANEL_ID = "rm-dispatch-center-panel";

   // PC横画面かつ店舗モードか判定（画面上の店舗表示・スタッフ表示も確実に拾う）
  function isDispatchCenterActive() {
    const isWide = window.innerWidth >= 900;
    const bodyText = document.body ? document.body.innerText : "";
    const isAdmin =
      (typeof window.isStoreAdmin !== "undefined" && Boolean(window.isStoreAdmin)) ||
      (typeof localStorage !== "undefined" && localStorage.getItem("rm_login_id") === "9001") ||
      (typeof currentUser !== "undefined" && currentUser && String(currentUser.id) === "9001") ||
      bodyText.includes("スタッフ現在地・ルート") ||
      bodyText.includes("倶知安ニセコ店");
    return isWide && isAdmin;
  }


  // 指令センター用スタイルを注入
  function injectStyles() {
    if (document.getElementById(CSS_ID)) return;
    const style = document.createElement("style");
    style.id = CSS_ID;
    style.textContent = `
      body.dispatch-center-on #map,
      body.dispatch-center-on .maplibregl-map {
        width: 60vw !important;
        right: 40vw !important;
      }
      #${PANEL_ID} {
        position: fixed;
        top: 0;
        right: 0;
        width: 40vw;
        height: 100vh;
        background: #0f172a;
        color: #f8fafc;
        border-left: 2px solid #334155;
        display: none;
        flex-direction: column;
        z-index: 9000;
        font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif;
        box-sizing: border-box;
      }
      body.dispatch-center-on #${PANEL_ID} {
        display: flex;
      }
      .dc-header {
        padding: 10px 14px;
        background: #1e293b;
        border-bottom: 1px solid #334155;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 14px;
        font-weight: 700;
        flex-shrink: 0;
      }
      .dc-header-sub {
        font-size: 12px;
        color: #94a3b8;
        font-weight: 500;
      }
      .dc-slots {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px;
        overflow-y: auto;
        min-height: 0;
      }
      .dc-slot {
        flex: 1 0 calc(25% - 6px);
        min-height: 140px;
        background: #1e293b;
        border: 1px solid #334155;
        border-radius: 10px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        cursor: pointer;
        transition: border-color 0.15s;
      }
      .dc-slot:hover {
        border-color: #38bdf8;
      }
      .dc-slot.offline {
        opacity: 0.55;
      }
      .dc-slot-head {
        padding: 6px 10px;
        background: #0f172a;
        border-bottom: 1px solid #334155;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13px;
        font-weight: 700;
        flex-shrink: 0;
      }
      .dc-dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        margin-right: 6px;
        background: #64748b;
      }
      .dc-dot.online { background: #22c55e; }
      .dc-dot.busy { background: #f59e0b; }
      .dc-slot-count {
        font-size: 11px;
        color: #94a3b8;
        font-weight: 600;
      }
      .dc-list {
        flex: 1;
        overflow-y: auto;
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .dc-item {
        background: #0f172a;
        border: 1px solid #334155;
        border-radius: 7px;
        padding: 6px 8px;
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
      }
      .dc-item.done {
        opacity: 0.65;
      }
      .dc-badge {
        flex-shrink: 0;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
      }
      .dc-badge.done {
        background: #14532d;
        color: #4ade80;
      }
      .dc-badge.pending {
        background: #78350f;
        color: #fbbf24;
      }
      .dc-times {
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        font-size: 11px;
        line-height: 1.25;
        color: #cbd5e1;
        min-width: 68px;
      }
      .dc-time-main {
        color: #fde047;
        font-weight: 700;
      }
      .dc-addr {
        flex: 1;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        color: #f1f5f9;
        font-weight: 600;
      }
      .dc-empty {
        color: #64748b;
        font-size: 12px;
        padding: 12px 6px;
        text-align: center;
      }
    `;
    document.head.appendChild(style);
  }

  // パネルの箱を作成
  function ensurePanel() {
    injectStyles();
    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement("aside");
      panel.id = PANEL_ID;
      panel.innerHTML = `
        <div class="dc-header">
          <span>📡 配達指令センター</span>
          <span class="dc-header-sub" id="dcClock">--:--</span>
        </div>
        <div class="dc-slots" id="dcSlots"></div>
      `;
      document.body.appendChild(panel);
    }
    return panel;
  }

  // スタッフ一覧と配達リストを既存データから取得（アプリ内の変数名に柔軟対応）
  function getStaffAndDeliveries() {
    const staffList = [];
    const rawStaff =
      window.activeStaffList ||
      window.staffLocations ||
      window.allStaffData ||
      [];

    if (Array.isArray(rawStaff)) {
      rawStaff.forEach((s) => staffList.push(s));
    } else if (rawStaff && typeof rawStaff === "object") {
      Object.entries(rawStaff).forEach(([id, s]) => {
        staffList.push(Object.assign({ id }, s));
      });
    }

    // 店舗自身(9001)を除外
    const filtered = staffList.filter((s) => String(s.id || s.staffId || "") !== "9001");

    // 4枠ぶんは最低でも表示する
    return filtered;
  }

  // HTMLエスケープ
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // 画面を描画
  function renderDispatchCenter() {
    const active = isDispatchCenterActive();
    document.body.classList.toggle("dispatch-center-on", active);
    if (!active) return;

    ensurePanel();

    // 時刻更新
    const clockEl = document.getElementById("dcClock");
    if (clockEl) {
      const now = new Date();
      clockEl.textContent = now.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
    }

    const slotsEl = document.getElementById("dcSlots");
    if (!slotsEl) return;

    const staffList = getStaffAndDeliveries();
    const totalSlots = Math.max(4, staffList.length);
    let html = "";

    for (let i = 0; i < totalSlots; i++) {
      const s = staffList[i];
      if (!s) {
        html += `
          <div class="dc-slot offline">
            <div class="dc-slot-head">
              <span><span class="dc-dot"></span>枠 ${i + 1}（未ログイン）</span>
              <span class="dc-slot-count">---</span>
            </div>
            <div class="dc-list"><div class="dc-empty">ログイン待機中</div></div>
          </div>
        `;
        continue;
      }

      const name = s.name || s.staffName || s.id || `スタッフ${i + 1}`;
      const deliveries = Array.isArray(s.deliveries)
        ? s.deliveries
        : Array.isArray(s.assignedDeliveries)
        ? s.assignedDeliveries
        : [];

      const hasPending = deliveries.some((d) => !d.done && d.status !== "done");
      const dotClass = hasPending ? "busy" : "online";
      const doneCount = deliveries.filter((d) => d.done || d.status === "done").length;

      let listHtml = "";
      if (deliveries.length === 0) {
        listHtml = `<div class="dc-empty">配達予定なし</div>`;
      } else {
        listHtml = deliveries
          .map((d) => {
            const isDone = Boolean(d.done || d.status === "done");
            const schedTime = d.deliveryTime || d.time || "--:--";
            const arrivedTime = d.arrivedAt || d.doneAt || (isDone ? "済" : "--:--");
            const addr = d.address || d.label || d.name || "住所未設定";
            return `
              <div class="dc-item ${isDone ? "done" : ""}">
                <span class="dc-badge ${isDone ? "done" : "pending"}">${isDone ? "済" : "未"}</span>
                <div class="dc-times">
                  <span class="dc-time-main">配 ${esc(schedTime)}</span>
                  <span>着 ${esc(arrivedTime)}</span>
                </div>
                <div class="dc-addr" title="${esc(addr)}">${esc(addr)}</div>
              </div>
            `;
          })
          .join("");
      }

      const lat = s.lat || (s.pos && s.pos.lat) || "";
      const lng = s.lng || (s.pos && s.pos.lng) || "";

      html += `
        <div class="dc-slot" data-lat="${lat}" data-lng="${lng}">
          <div class="dc-slot-head">
            <span><span class="dc-dot ${dotClass}"></span>${esc(name)}</span>
            <span class="dc-slot-count">完了 ${doneCount} / ${deliveries.length}件</span>
          </div>
          <div class="dc-list">${listHtml}</div>
        </div>
      `;
    }

    slotsEl.innerHTML = html;

    // スタッフ枠クリックで左の地図をその人の位置へズーム
    slotsEl.querySelectorAll(".dc-slot").forEach((el) => {
      el.addEventListener("click", () => {
        const lat = parseFloat(el.getAttribute("data-lat"));
        const lng = parseFloat(el.getAttribute("data-lng"));
        if (!isNaN(lat) && !isNaN(lng) && typeof map !== "undefined" && map) {
          map.flyTo({ center: [lng, lat], zoom: 16, duration: 500 });
        }
      });
    });

    if (typeof map !== "undefined" && map && typeof map.resize === "function") {
      map.resize();
    }
  }

  // 初期実行＆定期更新（2秒ごと）＋画面サイズ変更対応
  window.addEventListener("resize", renderDispatchCenter);
  setInterval(renderDispatchCenter, 2000);
  setTimeout(renderDispatchCenter, 500);
})();