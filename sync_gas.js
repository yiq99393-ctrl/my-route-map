// === 元の行番号: 4785 〜 5121 行目 ===
        const a = nomJson.address;
        const pref = a.province || a.state || "";
        const county = a.county || "";
        const city = a.city || a.town || a.village || "";
        const sub = a.quarter || a.neighbourhood || a.suburb || gsiTown || "";
        const full = `${pref}${county}${city}${sub}`.trim();
        if (full) return full;
      }
    } catch (e) {}

    if (gsiTown) return gsiTown;

    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      let nearestAddr = "";
      let minD = 0.005;
      savedPins.forEach(p => {
        if (!p || String(p.name || "").startsWith("__")) return;
        const meta = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
        const addrCand = String(meta.address || "").trim();
        if (!addrCand) return;
        const d = Math.hypot((p.lng - lng), (p.lat - lat));
        if (d < minD) { minD = d; nearestAddr = addrCand; }
      });
      if (nearestAddr) {
        return nearestAddr.replace(/[0-9０-９\-ー－―‐]+.*$/, "").trim();
      }
    }

    return "";
  }

  async function backfillMissingAreas() {
    let updated = false;
    for (const b of jutakuBuildings) {
      if (!b.area) {
        const area = await resolveAreaName(b.lng, b.lat);
        if (area) {
          b.area = area;
          updated = true;
        }
      }
    }
    if (updated) saveJutakuStamps();
  }

  function getTodayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function recordDeliveryCompletion(targetLabel) {
    syncEmployeeFromApp();
    const today = getTodayStr();
    const nowTime = new Date().toTimeString().slice(0, 5);
    deliveryLogs.unshift({
      id: Date.now(),
      date: today,
      time: nowTime,
      empId: currentEmpId || "未ログイン",
      label: targetLabel || "配達完了"
    });
    localStorage.setItem("rm_daily_delivery_logs_v1", JSON.stringify(deliveryLogs));
  }

  function checkIsAdminMode() {
    if (typeof isAdmin !== "undefined" && isAdmin) return true;
    const trackerBtn = document.getElementById("adminStaffTrackerBtn");
    if (trackerBtn && trackerBtn.style.display !== "none" && trackerBtn.style.display !== "") return true;
    const adminBar = document.getElementById("adminDispatchControlBar");
    if (adminBar && adminBar.style.display !== "none" && adminBar.style.display !== "") return true;
    return false;
  }

  document.querySelectorAll("#rightMapStack button").forEach(btn => {
    const id = (btn.id || "").toLowerCase();
    const title = (btn.title || btn.getAttribute("aria-label") || "");
    if (id.includes("sat") || title.includes("衛星") || btn.innerHTML.includes("🛰")) {
      btn.style.setProperty("display", "none", "important");
    }
  });

  const extraStyle = document.createElement("style");
  extraStyle.id = "rmSearchScreenCustomStyle";
  extraStyle.textContent = `
    #rmSearchOverlayScreen {
      position: fixed !important; inset: 0 !important;
      width: 100% !important; height: 100% !important;
      z-index: 9900 !important; background: #ffffff !important;
      display: none; flex-direction: column;
      padding-top: calc(env(safe-area-inset-top, 12px) + 10px);
      pointer-events: auto !important;
    }
    .rm-so-top { display: flex; align-items: center; gap: 8px; padding: 0 12px 12px; }
    .rm-so-side-btn {
      width: 38px; height: 38px; border: none; background: none;
      font-size: 26px; font-weight: 600; color: #1e293b;
      display: flex; align-items: center; justify-content: center;
      cursor: pointer; padding: 0; flex-shrink: 0;
    }
    .rm-so-pill {
      flex: 1; display: flex; align-items: center; gap: 8px;
      border: 1.5px solid #cbd5e1; border-radius: 24px;
      height: 44px; padding: 0 14px; background: #ffffff;
      box-shadow: 0 1px 4px rgba(0,0,0,0.04);
    }
    .rm-so-pill input {
      flex: 1; border: none; background: transparent;
      font-size: 16px; font-weight: 600; color: #0f172a; outline: none; min-width: 0;
    }
    .rm-so-4grid {
      display: grid; grid-template-columns: repeat(4, 1fr);
      padding: 8px 16px 14px; border-bottom: 1px solid #f1f5f9; text-align: center;
    }
    .rm-so-qbtn {
      background: none; border: none; display: flex; flex-direction: column;
      align-items: center; gap: 6px; cursor: pointer; padding: 6px 4px;
    }
    .rm-so-qbtn span { font-size: 11px; font-weight: 800; color: #1e293b; }
    .rm-so-body { flex: 1; overflow-y: auto; padding: 14px 20px; }
    .rm-so-hist-head {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 14px; font-weight: 900; color: #0f172a; margin-bottom: 10px;
    }
    .rm-so-hist-item {
      display: flex; align-items: center; justify-content: space-between;
      padding: 13px 2px; border-bottom: 1px solid #f1f5f9;
      font-size: 15px; font-weight: 700; color: #1e293b; cursor: pointer;
    }
    .rm-so-hit-badge {
      display: inline-block;
      background: #f0fdfa;
      color: #0d9488;
      border: 1px solid #99f6e4;
      font-size: 11px;
      font-weight: 900;
      padding: 2px 7px;
      border-radius: 6px;
      margin-right: 6px;
    }
  `;
  document.head.appendChild(extraStyle);

  function setSatelliteOnlyMode(enable) {
    document.body.classList.toggle("satellite-mode", enable);
    if (typeof map === "undefined" || !map || !map.isStyleLoaded()) return;

    if (!map.getSource("rm-gsi-aerial")) {
      map.addSource("rm-gsi-aerial", {
        type: "raster",
        tiles: ["https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"],
        tileSize: 256,
        attribution: "国土地理院"
      });
      const layers = map.getStyle().layers || [];
      const firstLabel = layers.find(l => l.type === "symbol");
      map.addLayer({
        id: "rm-gsi-aerial-layer",
        type: "raster",
        source: "rm-gsi-aerial",
        layout: { visibility: "none" }
      }, firstLabel ? firstLabel.id : undefined);
    }
    map.setLayoutProperty("rm-gsi-aerial-layer", "visibility", enable ? "visible" : "none");
  }

  const stampLayer = document.createElement("div");
  stampLayer.id = "rmJutakuStampLayer";
  document.body.appendChild(stampLayer);

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderJutakuStampElements() {
    stampLayer.innerHTML = "";
    jutakuBuildings.forEach(b => {
      const el = document.createElement("div");
      const szCls = b.size === "sm" ? "sz-sm" : (b.size === "lg" ? "sz-lg" : "");
      el.className = `rm-jutaku-stamp ${szCls}`.trim();
      el.dataset.sid = String(b.id);
      el.innerHTML = `
        ${b.name ? `<span class="rm-js-name">${escapeHtml(b.name)}</span>` : ""}
        ${b.banchi ? `<span class="rm-js-banchi">${escapeHtml(b.banchi)}</span>` : ""}
      `;

      let startX = 0, startY = 0, moved = false, dragging = false;

      const canEditStampNow = () => Boolean(isFineAdjustMode || isFineTuneMode);

      const onStart = (clientX, clientY) => {
        if (!canEditStampNow()) return;
        startX = clientX;
        startY = clientY;
        moved = false;
        dragging = true;
        el.classList.add("dragging");
      };

      const onMove = (clientX, clientY) => {
        if (!dragging || !canEditStampNow() || typeof map === "undefined" || !map) return;
        const dx = clientX - startX;
        const dy = clientY - startY;
        if (Math.hypot(dx, dy) > 4) moved = true;
        if (moved) {
          const lngLat = map.unproject([clientX, clientY]);
          b.lng = lngLat.lng;
          b.lat = lngLat.lat;
          updateJutakuStampPositions();
        }
      };

      const onEnd = (e) => {
        if (!dragging) return;
        dragging = false;
        el.classList.remove("dragging");
        if (!canEditStampNow()) return;
        if (moved) {
          saveJutakuStamps();
          if (typeof showLiveToast === "function") showLiveToast("📍 スタンプ位置を保存しました");
        } else {
          if (e) e.stopPropagation();
          if (!isJutakuPlacing) {
            openJutakuInputModal([b.lng, b.lat], b);
          }
        }
      };

      el.addEventListener("touchstart", (e) => {
        if (!canEditStampNow() || e.touches.length !== 1) return;
        e.stopPropagation();
        onStart(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });

      el.addEventListener("touchmove", (e) => {
        if (!dragging || !canEditStampNow() || e.touches.length !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        onMove(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: false });

      el.addEventListener("touchend", (e) => {
        if (!canEditStampNow()) return;
        onEnd(e);
      });

      el.addEventListener("click", (e) => {
        if (!canEditStampNow() || moved) return;
        e.stopPropagation();
        if (!isJutakuPlacing) {
          openJutakuInputModal([b.lng, b.lat], b);
        }
      });

      stampLayer.appendChild(el);
    });
    updateJutakuStampPositions();
  }

  function updateJutakuStampPositions() {
    if (!isJutakuOn || typeof map === "undefined" || !map) return;
    const z = map.getZoom();
    if (z < 15.2) {
      stampLayer.style.visibility = "hidden";
      return;
    }
    stampLayer.style.visibility = "visible";

    const scale = z < 16.5 ? 0.85 : (z > 18.2 ? 1.15 : 1.0);
    const w = window.innerWidth;
    const h = window.innerHeight;

    const nodes = stampLayer.children;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const b = jutakuBuildings[i];
      if (!b) continue;
      const pt = map.project([b.lng, b.lat]);
      if (pt.x < -120 || pt.x > w + 120 || pt.y < -80 || pt.y > h + 80) {
        el.style.display = "none";
      } else {
        el.style.display = "block";
        el.style.transform = `translate(${pt.x}px, ${pt.y}px) translate(-50%, -50%) scale(${scale})`;
      }
    }
  }

  function applyMapTheme() {
    const isNavigating = document.body.classList.contains("nav-active");
    const useNight = mapThemeMode === "night" || (mapThemeMode === "auto" && isNavigating);
    document.body.classList.toggle("map-theme-night", useNight);

    if (typeof map !== "undefined" && map && map.isStyleLoaded()) {
      if (map.getLayer("rm-dark-osm-layer")) map.removeLayer("rm-dark-osm-layer");
      if (map.getSource("rm-dark-osm")) map.removeSource("rm-dark-osm");

      if (map.getLayer("custom-roads-fill")) {
        map.setPaintProperty("custom-roads-fill", "line-color", useNight ? "#64748b" : "#ffffff");
      }
      if (map.getLayer("custom-roads-casing")) {
        map.setPaintProperty("custom-roads-casing", "line-color", useNight ? "#94a3b8" : "#c8c4bc");
      }
      if (map.getLayer("custom-buildings-fill")) {
        map.setPaintProperty("custom-buildings-fill", "fill-color", useNight ? "#334155" : ["coalesce", ["get", "color"], "#e2e8f0"]);
      }
    }
  }

  /* =========================================================
     ピン・配達リスト・建物・付箋・標識 確実削除エンジン
     ========================================================= */
  function ensurePinUids() {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return;
    let changed = false;
    savedPins.forEach((p, idx) => {
      if (!p) return;
      if (!p._rmUid) {
        p._rmUid = p.id !== undefined && p.id !== null && String(p.id) !== ""
          ? String(p.id)
          : `rmp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        changed = true;
      }
    });
    if (changed && typeof savePinsToStorage === "function") {
      try { savePinsToStorage(); } catch (e) {}
    }
  }

  const _deletedPinBlockMap = new Map();

  function markPinDeletedLocally(id) {