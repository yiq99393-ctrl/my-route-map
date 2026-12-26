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

   async function sendStaffLocationOverride(targetStaffCode, newLat, newLng) {
     const st = liveStaffLocations.find(s => s.staffCode === targetStaffCode);
     const staffLabel = st ? st.staffName : targetStaffCode;
     resetAdminPickButtonsUI();

     const statusEl = document.getElementById("adminTransferStatusText");
     statusEl.textContent = `📡 ${staffLabel}さんの現在地ピン位置を更新中です...`;
     statusEl.style.display = "block";

     try {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `live_loc_${targetStaffCode}`,
           lat: String(newLat),
           lng: String(newLng),
           name: `${LIVE_LOCATION_PREFIX}${targetStaffCode}`,
           memo: JSON.stringify({
             online: true,
             staffName: staffLabel,
             staffCode: targetStaffCode,
             speedKmh: st ? st.speedKmh : 0,
             isNavigating: st ? st.isNavigating : false,
             destName: st ? st.destName : "",
             destLat: st ? st.destLat : null,
             destLng: st ? st.destLng : null,
             updatedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
             ts: Date.now()
           }),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });

       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `dispatch_cmd_${targetStaffCode}`,
           lat: String(newLat),
           lng: String(newLng),
           name: `${DISPATCH_CMD_PREFIX}${targetStaffCode}`,
           memo: JSON.stringify({
             cmdId: `cmd_${Date.now()}`,
             cmdType: "override_staff_pos",
             targetStaffCode,
             staffLat: newLat,
             staffLng: newLng,
             ts: Date.now()
           }),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });

       if (st) {
         st.lat = newLat;
         st.lng = newLng;
         lastWatchedRouteKey = "";
         renderLiveStaffMarkers();
         updateAdminWatchedStaffView(false);
       }

       statusEl.textContent = `✅ ${staffLabel}さんの現在地ピンを修正しました`;
       setTimeout(() => { statusEl.style.display = "none"; }, 4000);
     } catch (e) {
       statusEl.textContent = "⚠️ 位置修正の送信に失敗しました";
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

   async function sendRouteTransferToStaff(targetStaffCode, destLat, destLng, destName) {
     const st = liveStaffLocations.find(s => s.staffCode === targetStaffCode);
     const staffLabel = st ? st.staffName : targetStaffCode;
     resetAdminPickButtonsUI();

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
       ts: Date.now()
     };

     try {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `dispatch_cmd_${targetStaffCode}`,
           lat: String(destLat),
           lng: String(destLng),
           name: `${DISPATCH_CMD_PREFIX}${targetStaffCode}`,
           memo: JSON.stringify(cmdPayload),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });

       if (st) {
         st.destLat = destLat;
         st.destLng = destLng;
         st.destName = destName;
         lastWatchedRouteKey = "";
         updateAdminWatchedStaffView(true);
       }

       statusEl.textContent = `✅ ${staffLabel}さんへ「${destName}」を転送しました`;
       setTimeout(() => { statusEl.style.display = "none"; }, 5000);
     } catch (e) {
       statusEl.textContent = "⚠️ 転送に失敗しました。通信を確認してください";
     }
   }
