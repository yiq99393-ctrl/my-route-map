// === 元の行番号: 3761 〜 3963 行目 ===
       sheet.querySelectorAll(".rm-pd-copy").forEach(btn => {
         btn.addEventListener("click", async () => {
           const target = document.getElementById(btn.dataset.copyTarget);
           const txt = target ? target.textContent.trim() : "";
           if (!txt) return;
           try { await navigator.clipboard.writeText(txt); } catch (e) {}
           if (typeof showLiveToast === "function") showLiveToast(`📋 コピーしました: ${txt}`);
         });
       });
     }

     const latStr = Number(lat).toFixed(7);
     const lngStr = Number(lng).toFixed(7);
     const plusCode = encodePlusCode(Number(lat), Number(lng));
     const addrEl = document.getElementById("rmPdAddress");
     addrEl.textContent = presetAddr || "住所を取得中...";
     document.getElementById("rmPdLatLng").textContent = `${latStr},${lngStr}`;
     document.getElementById("rmPdPlusCode").textContent = plusCode;

     const w3wEl = document.getElementById("rmPdW3wLink");
     w3wEl.href = `https://what3words.com/${latStr},${lngStr}`;
     w3wEl.textContent = `what3words で位置を確認 (${plusCode})`;

     svBtn.onclick = () => {
       const svUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${latStr},${lngStr}`;
       window.open(svUrl, "_blank", "noopener");
     };

     document.getElementById("rmPdNavBtn").onclick = () => {
       const destName = addrEl.textContent.trim() || `${latStr}, ${lngStr}`;
       closePlaceDetailSheet(false);
       openRoutePreview(Number(lat), Number(lng), destName);
     };

     document.getElementById("rmPdRegBtn").onclick = () => {
       const destName = addrEl.textContent.trim();
       const cleanAddr = destName === "住所を取得中..." ? "" : destName;
       closePlaceDetailSheet(false);
       openPinEditModal(null, Number(lat), Number(lng), { address: cleanAddr, name: cleanAddr });
     };

     const starBtn = document.getElementById("rmPdStarBtn");
     starBtn.textContent = "☆";
     starBtn.style.color = "#64748b";
     starBtn.onclick = () => {
       const isFav = starBtn.textContent === "★";
       starBtn.textContent = isFav ? "☆" : "★";
       starBtn.style.color = isFav ? "#64748b" : "#f59e0b";
       if (!isFav && typeof showLiveToast === "function") {
         showLiveToast("⭐ 地点をブックマークしました");
       }
     };

     // 登録済みの住宅地図スタンプ・建物・付箋・ピン・検索辞書を周辺35mから検索
     const regItems = [];
     const tapLat = Number(lat), tapLng = Number(lng);
     const distM = (la1, ln1, la2, ln2) => Math.hypot((la1 - la2) * 111320, (ln1 - ln2) * 111320 * Math.cos(la1 * Math.PI / 180));

     if (typeof jutakuBuildings !== "undefined" && Array.isArray(jutakuBuildings)) {
       jutakuBuildings.forEach(b => {
         if (distM(tapLat, tapLng, b.lat, b.lng) <= 35) {
           const label = [b.name, b.banchi].filter(Boolean).join(" ");
           if (label) regItems.push({ kind: "住宅地図", text: label, area: b.area || "" });
         }
       });
     }
     if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
       mapAnnotations.forEach(a => {
         if (!a) return;
         if (a.type === "building" && a.address) {
           const cLat = a.centerLat || (Array.isArray(a.coords) && a.coords[0] ? a.coords[0][1] : 0);
           const cLng = a.centerLng || (Array.isArray(a.coords) && a.coords[0] ? a.coords[0][0] : 0);
           if (cLat && distM(tapLat, tapLng, cLat, cLng) <= 45) {
             regItems.push({ kind: "登録建物", text: a.address, area: "" });
           }
         } else if (a.type === "sticky" && a.text && typeof a.lat === "number") {
           if (distM(tapLat, tapLng, a.lat, a.lng) <= 35) {
             regItems.push({ kind: "付箋メモ", text: a.text, area: "" });
           }
         }
       });
     }
     if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
       savedPins.forEach(p => {
         if (!p || String(p.name || "").startsWith("__")) return;
         if (typeof p.lat === "number" && distM(tapLat, tapLng, p.lat, p.lng) <= 35) {
           const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
           const label = [p.name, m.room, m.address].filter(Boolean).join(" / ");
           regItems.push({ kind: "登録ピン", text: label, area: "" });
         }
       });
     }

     let regBadgeBox = document.getElementById("rmPdRegisteredBox");
     if (!regBadgeBox) {
       regBadgeBox = document.createElement("div");
       regBadgeBox.id = "rmPdRegisteredBox";
       addrEl.parentElement.parentElement.insertBefore(regBadgeBox, addrEl.parentElement.nextSibling);
     }
     if (regItems.length > 0) {
       regBadgeBox.style.cssText = "background:#f0fdfa;border:1.5px solid #5eead4;border-radius:12px;padding:8px 12px;margin-bottom:10px;display:flex;flex-direction:column;gap:4px;";
       regBadgeBox.innerHTML = regItems.map(it =>
         `<div style="font-size:13.5px;font-weight:900;color:#0f172a;"><span style="display:inline-block;background:#0d9488;color:#fff;font-size:10px;padding:2px 6px;border-radius:6px;margin-right:6px;">${it.kind}</span>${it.text}</div>`
       ).join("");
     } else {
       regBadgeBox.style.display = "none";
       regBadgeBox.innerHTML = "";
     }

     document.body.classList.add("rm-place-detail-open");
     sheet.style.display = "block";
     svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
     svBtn.style.display = "flex";

     const primaryRegText = regItems.length > 0 ? regItems[0].text : "";
     if (primaryRegText && !presetAddr) {
       addrEl.textContent = primaryRegText;
     }

     if (!presetAddr) {
       const resolved = await fetchFullReverseAddress(tapLat, tapLng);
       if (resolved && sheet.style.display !== "none") {
         const combined = primaryRegText && !resolved.includes(primaryRegText)
           ? `${resolved} ${primaryRegText}`
           : (primaryRegText || resolved);
         addrEl.textContent = combined;
         lastSearchedAddress = combined;
         svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
       }
     }
   }

   function setTargetFlag(lat, lng, presetAddr = "") {
     if (!map) return;
     if (isNavigating || document.body.classList.contains("nav-active") || isDrawMode || window._rmBlockMapPin) return;
     if (presetAddr) lastSearchedAddress = presetAddr;
     if (selectedFlagMarker) { selectedFlagMarker.remove(); selectedFlagMarker = null; }

     const el = document.createElement("div");
     el.className = "target-flag-marker";
     el.style.cssText = "width:36px;height:46px;cursor:pointer;filter:drop-shadow(0 3px 6px rgba(15,23,42,0.35));";
     el.innerHTML = `
       <svg viewBox="0 0 36 46" width="36" height="46" xmlns="http://www.w3.org/2000/svg">
         <path d="M18 1C9.16 1 2 8.16 2 17c0 11.25 16 27 16 27s16-15.75 16-27C34 8.16 26.84 1 18 1z" fill="#ef4444" stroke="#ffffff" stroke-width="2.5"/>
         <circle cx="18" cy="17" r="6" fill="#ffffff"/>
       </svg>
     `;
     el.addEventListener("click", (e) => {
       e.stopPropagation();
       const pos = selectedFlagMarker.getLngLat();
       openPlaceDetailSheet(pos.lat, pos.lng, lastSearchedAddress);
     });

     selectedFlagMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: "bottom" }).setLngLat([lng, lat]).addTo(map);
     selectedFlagMarker.on("dragend", () => {
       const pos = selectedFlagMarker.getLngLat();
       document.getElementById("editPinLat").value = pos.lat;
       document.getElementById("editPinLng").value = pos.lng;
       openPlaceDetailSheet(pos.lat, pos.lng, "");
     });

     openPlaceDetailSheet(lat, lng, presetAddr);
   }

   function clearTargetFlag() {
     closePlaceDetailSheet(true);
   }

   function openPinEditModal(pin, lat, lng, preset = {}) {
     closeSheets();
     setTargetFlag(lat, lng);
     const meta = pin ? parsePinExtra(pin.memo) : {};

     document.getElementById("editPinId").value = pin ? pin.id : "";
     document.getElementById("editPinLat").value = lat;
     document.getElementById("editPinLng").value = lng;
     document.getElementById("pinAddressInput").value = meta.address || preset.address || "";
     document.getElementById("pinNameInput").value = pin ? pin.name : (preset.name || "");
     document.getElementById("pinRoomInput").value = meta.room || "";
     document.getElementById("pinFacilityInput").value = meta.facility || preset.facility || "";
     document.getElementById("pinAssigneeSelect").value = meta.assignee || preset.assignee || "";
     document.getElementById("pinMemoInput").value = meta.text || "";

     document.getElementById("pinSheetTitle").textContent = pin ? "配達先メモを編集" : "新規配達先メモを登録";
     document.getElementById("deletePinBtn").style.display = pin ? "inline-block" : "none";
     document.getElementById("adminDictBtnRow").style.display = isAdminMode ? "flex" : "none";
    const adminPinBox = document.getElementById("adminPinDispatchBox");
     if (isAdminMode) {
       adminPinBox.style.display = "block";
       const sel = document.getElementById("pinSheetDispatchStaffSelect");
       sel.innerHTML = buildStaffSelectOptionsHtml();
       document.getElementById("pinSheetDispatchSendBtn").onclick = async () => {
         const targetCode = sel.value;
         if (!targetCode) {
           alert("転送先のスタッフを選択してください。");
           return;
         }
         const targetLat = parseFloat(document.getElementById("editPinLat").value);
         const targetLng = parseFloat(document.getElementById("editPinLng").value);
         const destLabel = document.getElementById("pinNameInput").value.trim() ||
           document.getElementById("pinAddressInput").value.trim() ||
           "管理者指定地点";
         closeSheets();
// === 元の行番号: 4473 〜 4784 行目 ===

    function handleQrData(text) {
     executeSearch(text, true);
   }

 // 右側ボタン・汎用関数
   document.getElementById("zoomInBtn").addEventListener("click", () => { if (map) map.zoomIn({ duration: 250 }); });
   document.getElementById("zoomOutBtn").addEventListener("click", () => { if (map) map.zoomOut({ duration: 250 }); });
   document.getElementById("locateBtn").addEventListener("click", () => {
     followUser = true;
     if (userPos && map) {
       const cam = getMapCameraForOrientation(isNavigating);
       map.easeTo({
         center: [userPos.lng, userPos.lat],
         zoom: cam.zoom,
         pitch: cam.pitch,
         padding: cam.padding,
         duration: 500
       });
     }
   });
   document.getElementById("voiceToggleBtn").addEventListener("click", (e) => {
     voiceEnabled = !voiceEnabled;
     e.target.textContent = voiceEnabled ? "🔊" : "🔇";
     e.target.classList.toggle("active", voiceEnabled);
   });
   document.getElementById("rerouteBtn").addEventListener("click", () => triggerReroute());
   document.getElementById("syncBtn").addEventListener("click", () => fetchPins());
   document.getElementById("endNavBtn").addEventListener("click", () => stopNavigation());
   function closeSheets() {
     document.querySelectorAll(".modal-sheet").forEach(el => el.style.display = "none");
   }

   function calcDistanceMeters(lat1, lon1, lat2, lon2) {
     const R = 6371000;
     const dLat = (lat2 - lat1) * Math.PI / 180;
     const dLon = (lon2 - lon1) * Math.PI / 180;
     const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
     return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
   }

   function calcBearing(lat1, lon1, lat2, lon2) {
     const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
     const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
       Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
     return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
   }

   if ("serviceWorker" in navigator) {
     navigator.serviceWorker.register("./sw.js").catch(() => {});
   }
/* =========================================================
   Route Memo 統合UIスクリプト（微調整モード・リスト削除・レイヤー統合版）
   ========================================================= */
(function initRouteMemoCleanUI() {
  [
    "rmTopLeftCompass", "rmTopRightGroup", "rmBottomLeftHud",
    "rmCleanPanel", "rmBottomTabBar", "rmLayerModal",
    "rmSearchOverlayScreen", "rmSearchScreenCustomStyle",
    "rmNavCompleteBtn", "rmRoutePatternBar",
    "rmJutakuDrawBanner", "rmJutakuInputOverlay", "rmMyTakuhaiModal",
    "rmJutakuStampLayer", "rmPinManagerModal"
  ].forEach(id => {
    const old = document.getElementById(id);
    if (old) old.remove();
  });

  let isJutakuOn = false;
  let isTrafficOn = false;
  let mapThemeMode = "auto";
  let routeCandidates = [];
  let selectedCandidateIdx = 0;

  function normalizeSearchStr(str) {
    return String(str || "")
      .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/[ー－―‐‑–—]/g, "-")
      .replace(/[\s ]+/g, "")
      .toLowerCase();
  }

  function detectStaffContext() {
    let activeCode = "";
    let activeName = "";
    const codeSet = new Set();

    const varCandidates = [
      window.currentStaffCode, window.loggedInStaffCode, window.currentUserCode,
      window.staffCode, window.empCode, window.employeeCode, window.loginCode,
      window.currentUser && (window.currentUser.code || window.currentUser.staffCode || window.currentUser.id),
      window.currentStaff && (window.currentStaff.code || window.currentStaff.id)
    ];
    for (const v of varCandidates) {
      if (v !== undefined && v !== null && String(v).trim() !== "" && String(v).trim() !== "undefined") {
        activeCode = String(v).trim();
        break;
      }
    }

    const selEls = document.querySelectorAll("select, [data-staff-code], #currentStaffBadge, #staffSelect, #loginStaffSelect, #staffCodeSelect");
    selEls.forEach(el => {
      if (el.tagName === "SELECT") {
        const idOrCls = `${el.id} ${el.className}`.toLowerCase();
        if (idOrCls.includes("staff") || idOrCls.includes("emp") || idOrCls.includes("code") || idOrCls.includes("driver")) {
          Array.from(el.options).forEach(opt => {
            const val = String(opt.value || "").trim();
            if (val && val !== "all" && val !== "全員") codeSet.add(val);
          });
          if (!activeCode && el.value && el.value !== "all" && el.value !== "全員") {
            activeCode = String(el.value).trim();
            activeName = el.options[el.selectedIndex] ? el.options[el.selectedIndex].textContent.trim() : "";
          }
        }
      } else if (el.dataset && el.dataset.staffCode) {
        codeSet.add(el.dataset.staffCode);
        if (!activeCode) activeCode = el.dataset.staffCode;
      }
    });

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.startsWith("rm_")) continue;
        const kl = k.toLowerCase();
        const raw = localStorage.getItem(k);
        if (!raw) continue;

        if (kl.includes("staff") || kl.includes("emp") || kl.includes("code") || kl.includes("login") || kl.includes("user")) {
          if (raw.startsWith("{")) {
            const obj = JSON.parse(raw);
            const c = obj.code || obj.staffCode || obj.empCode || obj.employeeCode || obj.id;
            if (c) {
              codeSet.add(String(c));
              if (!activeCode && (kl.includes("current") || kl.includes("login") || kl.includes("active") || kl.includes("user"))) {
                activeCode = String(c);
                activeName = obj.name || obj.staffName || "";
              }
            }
          } else if (raw.startsWith("[")) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
              arr.forEach(item => {
                if (typeof item === "string" || typeof item === "number") {
                  codeSet.add(String(item));
                } else if (item && typeof item === "object") {
                  const c = item.code || item.staffCode || item.empCode || item.id;
                  if (c) codeSet.add(String(c));
                }
              });
            }
          } else if (raw.length <= 24 && !raw.includes(" ")) {
            if (!activeCode && (kl.includes("current") || kl.includes("login") || kl.includes("selected") || kl.includes("active") || kl.includes("code"))) {
              activeCode = raw.trim();
            }
            codeSet.add(raw.trim());
          }
        }
      }
    } catch (e) {}

    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      savedPins.forEach(p => {
        if (!p) return;
        const nm = String(p.name || "");
        if (nm.includes("STAFF") || nm.includes("EMP") || nm.includes("CODE")) {
          try {
            const parsed = JSON.parse(p.memo || "[]");
            if (Array.isArray(parsed)) {
              parsed.forEach(x => {
                const c = typeof x === "object" ? (x.code || x.id) : x;
                if (c) codeSet.add(String(c));
              });
            }
          } catch (e) {}
        }
        const m = String(p.memo || "").match(/担当[:：]\s*([A-Za-z0-9\-_]+)/);
        if (m && m[1] && m[1] !== "全員") codeSet.add(m[1]);
      });
    }

    if (activeCode) codeSet.add(activeCode);
    return {
      activeCode,
      activeName,
      codes: Array.from(codeSet)
    };
  }

  let currentEmpId = localStorage.getItem("rm_employee_id") || "";
  let manualOverrideEmp = false;
  let deliveryLogs = JSON.parse(localStorage.getItem("rm_daily_delivery_logs_v1") || "[]");

  function syncEmployeeFromApp() {
    const ctx = detectStaffContext();
    if (!manualOverrideEmp && ctx.activeCode && ctx.activeCode !== currentEmpId) {
      currentEmpId = ctx.activeCode;
      localStorage.setItem("rm_employee_id", currentEmpId);
    }
    if (!currentEmpId) {
      currentEmpId = ctx.codes[0] || "未ログイン";
    }
    return ctx;
  }

  let rawBuildings = JSON.parse(localStorage.getItem("rm_jutaku_buildings_v1") || "[]");
  let jutakuBuildings = rawBuildings.map(b => {
    const lng = typeof b.lng === "number" ? b.lng : (b.center ? b.center[0] : (b.coords && b.coords[0] ? b.coords[0][0] : 0));
    const lat = typeof b.lat === "number" ? b.lat : (b.center ? b.center[1] : (b.coords && b.coords[0] ? b.coords[0][1] : 0));
    return {
      id: b.id || Date.now() + Math.random(),
      name: b.name || "",
      banchi: b.banchi || "",
      area: b.area || "",
      size: b.size || "md",
      lng,
      lat
    };
  }).filter(b => b.lng !== 0 && b.lat !== 0);

  let isJutakuPlacing = false;
  let isFineTuneMode = false;
  let editingBuildingId = null;
  let pendingCoord = null;
  let selectedStampSize = "md";
  let mgrActiveTab = "pins";
  let _jutakuSyncRunning = false;
  let _jutakuSyncQueued = false;

  async function syncJutakuStampsToGas() {
    if (typeof GAS_URL === "undefined") return;
    if (_jutakuSyncRunning) {
      _jutakuSyncQueued = true;
      return;
    }
    _jutakuSyncRunning = true;
    window._lastJutakuSaveTs = Date.now();
    try {
      await fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({
          action: "save",
          id: "shared_jutaku_stamps_v1",
          lat: "0",
          lng: "0",
          name: JUTAKU_STAMP_PIN_NAME,
          memo: JSON.stringify(jutakuBuildings),
          staff: (typeof currentUser !== "undefined" && currentUser) ? currentUser : "staff",
          updated: new Date().toLocaleString("ja-JP")
        })
      });
    } catch (e) {} finally {
      window._lastJutakuSaveTs = Date.now();
      _jutakuSyncRunning = false;
      if (_jutakuSyncQueued) {
        _jutakuSyncQueued = false;
        syncJutakuStampsToGas();
      }
    }
  }

  function saveJutakuStamps() {
    window._lastJutakuSaveTs = Date.now();
    localStorage.setItem("rm_jutaku_buildings_v1", JSON.stringify(jutakuBuildings));
    syncJutakuStampsToGas();
  }

  window.rmApplySharedJutakuStamps = function(parsedStamps) {
    if (!Array.isArray(parsedStamps)) return;
    if (_jutakuSyncRunning || _jutakuSyncQueued || isJutakuPlacing) return;
    const recentlySavedLocal = window._lastJutakuSaveTs && (Date.now() - window._lastJutakuSaveTs < 20000);
    if (recentlySavedLocal) return;

    if (!window._jutakuInitialMerged && jutakuBuildings.length > 0) {
      window._jutakuInitialMerged = true;
      const existingIds = new Set(parsedStamps.map(s => String(s.id)));
      const localOnly = jutakuBuildings.filter(b => !existingIds.has(String(b.id)));
      if (localOnly.length > 0) {
        jutakuBuildings = parsedStamps.concat(localOnly);
        saveJutakuStamps();
      } else {
        jutakuBuildings = parsedStamps;
        localStorage.setItem("rm_jutaku_buildings_v1", JSON.stringify(jutakuBuildings));
      }
    } else {
      window._jutakuInitialMerged = true;
      jutakuBuildings = parsedStamps;
      localStorage.setItem("rm_jutaku_buildings_v1", JSON.stringify(jutakuBuildings));
    }
    renderJutakuStampElements();
  };

  window.rmPushLocalJutakuStamps = function() {
    if (jutakuBuildings.length > 0) {
      window._jutakuInitialMerged = true;
      syncJutakuStampsToGas();
    }
  };

  async function resolveAreaName(lng, lat) {
    let gsiTown = "";
    try {
      const res = await fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lng}`);
      const json = await res.json();
      if (json && json.results && json.results.lv01Nm) {
        gsiTown = String(json.results.lv01Nm).trim();
      }
    } catch (e) {}

    try {
      const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=ja`);
      const nomJson = await nomRes.json();
      if (nomJson && nomJson.address) {