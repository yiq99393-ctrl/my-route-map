// === 元の行番号: 5415 〜 6699 行目 ===

          navBtn.parentElement.insertBefore(rowDelBtn, navBtn.nextSibling);
        });
      }
    }
  }

  /* =========================================================
     左上コンパス & 右上コントロール（レイヤー・住宅地図のみ）
     ========================================================= */
  const compass = document.createElement("div");
  compass.id = "rmTopLeftCompass";
  compass.innerHTML = `<span class="n-txt">N</span><span class="n-arr" id="rmCompassArr">▲</span>`;
  compass.addEventListener("click", () => {
    if (typeof map !== "undefined" && map) map.easeTo({ bearing: 0, pitch: 0, duration: 300 });
  });
  document.body.appendChild(compass);

  const topRight = document.createElement("div");
  topRight.id = "rmTopRightGroup";
  topRight.innerHTML = `
    <button type="button" id="rmLayerOpenBtn" class="rm-circle-white" title="レイヤー・微調整・削除">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
        <polyline points="2 12 12 17 22 12"></polyline>
        <polyline points="2 17 12 22 22 17"></polyline>
      </svg>
    </button>
    <button type="button" id="rmJutakuBtn" class="rm-circle-white rm-jutaku-btn">
      <span>住宅<br>地図</span>
      <span id="rmJutakuState" style="font-size:10px;margin-top:1px;">OFF</span>
    </button>
    <button type="button" id="rmJutakuQuickAddBtn" class="rm-jutaku-add-pill">＋ 番地登録</button>
  `;
  document.body.appendChild(topRight);

let continuousRegCount = 0;

  const drawBanner = document.createElement("div");
  drawBanner.id = "rmJutakuDrawBanner";
  drawBanner.innerHTML = `
    <div class="rm-jdb-msg" id="rmJdbMsg">連続登録中：建物の位置をタップ</div>
    <div class="rm-jdb-actions">
      <button type="button" class="rm-jdb-btn list" id="rmJdbOpenMgrBtn" style="display:none;">一覧管理</button>
      <button type="button" class="rm-jdb-btn cancel" id="rmJdbCancelBtn" style="background:#0d9488;color:#ffffff;">保存して終了</button>
    </div>
  `;
  document.body.appendChild(drawBanner);

  const inputOverlay = document.createElement("div");
  inputOverlay.id = "rmJutakuInputOverlay";
  inputOverlay.innerHTML = `
    <div class="rm-ji-card">
      <div style="font-size:16px;font-weight:900;color:#0f172a;margin-bottom:6px;">番地・表札スタンプ登録</div>
      <div id="rmJiAutoAddrBadge" style="font-size:12px;font-weight:800;color:#0d9488;background:#f0fdfa;border:1px solid #99f6e4;border-radius:8px;padding:6px 10px;margin-bottom:10px;">📍 住所を自動取得中...</div>
      <label style="font-size:12px;font-weight:800;color:#475569;">番地・号（赤紫文字）</label>
      <input type="text" id="rmJiBanchi" class="rm-ji-input" placeholder="例: 51-1 / 208-42" />
      <label style="font-size:12px;font-weight:800;color:#475569;">アパート名・建物名・表札（黒文字・任意）</label>
      <input type="text" id="rmJiName" class="rm-ji-input" placeholder="例: Wood Maison I / 鈴木" />

      <div id="rmJiNudgeSection" style="display:none;">
        <label style="font-size:11px;font-weight:800;color:#475569;">位置の微調整（地図上で指ドラッグ移動も可）</label>
        <div class="rm-nudge-pad" style="margin-top:4px;">
          <button type="button" class="rm-nudge-btn" data-dlat="0.000012" data-dlng="0">↑ 上</button>
          <button type="button" class="rm-nudge-btn" data-dlat="-0.000012" data-dlng="0">↓ 下</button>
          <button type="button" class="rm-nudge-btn" data-dlat="0" data-dlng="-0.000015">← 左</button>
          <button type="button" class="rm-nudge-btn" data-dlat="0" data-dlng="0.000015">→ 右</button>
        </div>
      </div>

      <label style="font-size:11px;font-weight:800;color:#475569;">文字サイズ</label>
      <div style="display:flex;gap:6px;margin:4px 0 10px;" id="rmJiSizeRow">
        <button type="button" class="rm-sz-btn" data-sz="sm">小</button>
        <button type="button" class="rm-sz-btn active" data-sz="md">標準</button>
        <button type="button" class="rm-sz-btn" data-sz="lg">大</button>
      </div>

      <label style="font-size:11px;font-weight:800;color:#64748b;">検索用 住所・町名（自動入力・編集可）</label>
      <input type="text" id="rmJiArea" class="rm-ji-input" style="height:36px;font-size:12px;background:#f8fafc;" placeholder="自動取得中..." />
      <div style="display:flex;gap:8px;margin-top:4px;">
        <button type="button" id="rmJiDeleteBtn" style="display:none;border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:10px 12px;font-size:13px;font-weight:900;cursor:pointer;">削除</button>
        <button type="button" id="rmJiCancelBtn" style="flex:1;border:none;background:#f1f5f9;color:#475569;border-radius:12px;padding:10px;font-size:13px;font-weight:900;cursor:pointer;">スキップ</button>
        <button type="button" id="rmJiSaveBtn" style="flex:1.5;border:none;background:#0d9488;color:#ffffff;border-radius:12px;padding:10px;font-size:13px;font-weight:900;cursor:pointer;">追加して次へ</button>
      </div>
    </div>
  `;
  document.body.appendChild(inputOverlay);

  inputOverlay.querySelectorAll(".rm-nudge-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (editingBuildingId === null) return;
      const target = jutakuBuildings.find(b => String(b.id) === String(editingBuildingId));
      if (!target) return;
      target.lat += Number(btn.dataset.dlat || 0);
      target.lng += Number(btn.dataset.dlng || 0);
      saveJutakuStamps();
      updateJutakuStampPositions();
    });
  });

  inputOverlay.querySelectorAll(".rm-sz-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      inputOverlay.querySelectorAll(".rm-sz-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      selectedStampSize = btn.dataset.sz;
    });
  });

  function updateJutakuBannerState() {
    const msgEl = document.getElementById("rmJdbMsg");
    const closeBtn = document.getElementById("rmJdbCancelBtn");
    if (isJutakuPlacing) {
      msgEl.textContent = continuousRegCount > 0
        ? `連続登録中（${continuousRegCount}件追加済）：次の建物をタップ`
        : "連続登録中：地図上の建物をタップしてください";
      closeBtn.textContent = "保存して終了";
      closeBtn.style.background = "#0d9488";
      closeBtn.style.color = "#ffffff";
    } else if (isFineTuneMode) {
      msgEl.textContent = "微調整中：ピン・建物・付箋・標識をタップで削除／スタンプは調整・削除";
      closeBtn.textContent = "終了";
      closeBtn.style.background = "#ef4444";
      closeBtn.style.color = "#ffffff";
    }
  }

  function startJutakuRegisterMode() {
    stopFineTuneMode();
    if (typeof closePlaceDetailSheet === "function") closePlaceDetailSheet(true);
    if (!isJutakuOn) {
      isJutakuOn = true;
      document.getElementById("rmJutakuBtn").classList.add("active");
      document.getElementById("rmJutakuState").textContent = "ON";
      document.body.classList.add("jutaku-map-on");
      updateJutakuStampPositions();
    }
    continuousRegCount = 0;
    isJutakuPlacing = true;
    window._rmBlockMapPin = true;
    document.getElementById("rmJdbOpenMgrBtn").style.display = "none";
    updateJutakuBannerState();
    drawBanner.style.display = "flex";
  }

  function stopJutakuRegisterMode(flushSave = false) {
    const wasPlacing = isJutakuPlacing;
    isJutakuPlacing = false;
    window._rmBlockMapPin = Boolean(isFineTuneMode);
    if (!isFineTuneMode) drawBanner.style.display = "none";
    if (wasPlacing && flushSave) {
      saveJutakuStamps();
      if (typeof showLiveToast === "function") {
        showLiveToast(`✅ 番地スタンプを保存しました（今回 ${continuousRegCount}件追加）`);
      }
    }
    continuousRegCount = 0;
  }

  function startFineTuneMode() {
    stopJutakuRegisterMode(false);
    if (typeof closePlaceDetailSheet === "function") closePlaceDetailSheet(true);
    isFineTuneMode = true;
    window._rmBlockMapPin = true;
    document.body.classList.add("rm-finetune-active");
    if (!isJutakuOn && jutakuBuildings.length > 0) {
      isJutakuOn = true;
      document.getElementById("rmJutakuBtn").classList.add("active");
      document.getElementById("rmJutakuState").textContent = "ON";
      document.body.classList.add("jutaku-map-on");
      updateJutakuStampPositions();
    }
    document.getElementById("rmJdbOpenMgrBtn").style.display = "inline-block";
    updateJutakuBannerState();
    drawBanner.style.display = "flex";
  }

  function stopFineTuneMode() {
    isFineTuneMode = false;
    window._rmBlockMapPin = Boolean(isJutakuPlacing);
    document.body.classList.remove("rm-finetune-active");
    document.getElementById("rmJdbOpenMgrBtn").style.display = "none";
    if (!isJutakuPlacing) drawBanner.style.display = "none";
  }

  async function openJutakuInputModal(coord, existingObj) {
    pendingCoord = coord;
    editingBuildingId = existingObj ? existingObj.id : null;
    document.getElementById("rmJiName").value = existingObj ? (existingObj.name || "") : "";
    document.getElementById("rmJiBanchi").value = existingObj ? (existingObj.banchi || "") : "";
    const areaInput = document.getElementById("rmJiArea");
    const addrBadge = document.getElementById("rmJiAutoAddrBadge");
    areaInput.value = existingObj ? (existingObj.area || "") : "";
    addrBadge.textContent = areaInput.value ? `📍 ${areaInput.value}` : "📍 住所を自動取得中...";
    document.getElementById("rmJiDeleteBtn").style.display = existingObj ? "block" : "none";
    document.getElementById("rmJiNudgeSection").style.display = existingObj ? "block" : "none";
    document.getElementById("rmJiSaveBtn").textContent = existingObj ? "保存して閉じる" : (isJutakuPlacing ? "追加して次へ" : "保存して表示");

    selectedStampSize = (existingObj && existingObj.size) ? existingObj.size : "md";
    inputOverlay.querySelectorAll(".rm-sz-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.sz === selectedStampSize);
    });

    inputOverlay.style.display = "flex";
    if (!existingObj) setTimeout(() => document.getElementById("rmJiBanchi").focus(), 50);

    if (!areaInput.value && coord) {
      const detected = await resolveAreaName(coord[0], coord[1]);
      if (detected) {
        if (!areaInput.value) areaInput.value = detected;
        addrBadge.textContent = `📍 ${detected}`;
      } else {
        addrBadge.textContent = `📍 座標: ${coord[1].toFixed(5)}, ${coord[0].toFixed(5)}`;
      }
    }
  }

  function attachMapStampListeners() {
    if (typeof map === "undefined" || !map || map._rmStampHooked) return;
    map._rmStampHooked = true;

    map.on("move", updateJutakuStampPositions);
    map.on("zoom", updateJutakuStampPositions);
    map.on("rotate", updateJutakuStampPositions);

    map.on("click", (e) => {
      if (isFineTuneMode) {
        eraseItemAtScreenPoint(e.point, e.lngLat);
        return;
      }
      if (!isJutakuPlacing) return;
      openJutakuInputModal([e.lngLat.lng, e.lngLat.lat], null);
    });
  }

  document.getElementById("rmJutakuQuickAddBtn").addEventListener("click", startJutakuRegisterMode);
  document.getElementById("rmJdbOpenMgrBtn").addEventListener("click", () => {
    openPinManagerModal("pins");
  });
  document.getElementById("rmJdbCancelBtn").addEventListener("click", () => {
    stopJutakuRegisterMode(true);
    stopFineTuneMode();
  });

  document.getElementById("rmJiCancelBtn").addEventListener("click", () => {
    inputOverlay.style.display = "none";
  });

  document.getElementById("rmJiDeleteBtn").addEventListener("click", () => {
    if (editingBuildingId !== null) {
      jutakuBuildings = jutakuBuildings.filter(b => String(b.id) !== String(editingBuildingId));
      saveJutakuStamps();
      renderJutakuStampElements();
      if (pinManagerModal.style.display === "flex") renderPinManagerModal();
    }
    inputOverlay.style.display = "none";
  });

  document.getElementById("rmJiSaveBtn").addEventListener("click", async () => {
    const nameVal = document.getElementById("rmJiName").value.trim();
    const banchiVal = document.getElementById("rmJiBanchi").value.trim();
    let areaVal = document.getElementById("rmJiArea").value.trim();
    if (!nameVal && !banchiVal) {
      alert("番地・号 または アパート名・表札 のどちらかを入力してください");
      return;
    }
    if (!areaVal && pendingCoord) {
      areaVal = await resolveAreaName(pendingCoord[0], pendingCoord[1]);
    }
    if (editingBuildingId !== null) {
      const idx = jutakuBuildings.findIndex(b => String(b.id) === String(editingBuildingId));
      if (idx >= 0) {
        jutakuBuildings[idx].name = nameVal;
        jutakuBuildings[idx].banchi = banchiVal;
        jutakuBuildings[idx].area = areaVal;
        jutakuBuildings[idx].size = selectedStampSize;
      }
    } else if (pendingCoord) {
      jutakuBuildings.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: nameVal,
        banchi: banchiVal,
        area: areaVal,
        size: selectedStampSize,
        lng: pendingCoord[0],
        lat: pendingCoord[1]
      });
      if (isJutakuPlacing) {
        continuousRegCount += 1;
        updateJutakuBannerState();
      }
    }
    saveJutakuStamps();
    renderJutakuStampElements();
    if (pinManagerModal.style.display === "flex") renderPinManagerModal();
    inputOverlay.style.display = "none";
  });

  renderJutakuStampElements();
  setTimeout(backfillMissingAreas, 1500);

 /* =========================================================
     走行ルート自動学習 ＆ 次回優先案内（UI非表示・完全自動）
     ========================================================= */
  (function initAutoRouteMemory() {
    if (window._rmAutoRouteMemoryReady) return;
    window._rmAutoRouteMemoryReady = true;

    const STORAGE_KEY = "rm_learned_routes_v1";
    let learnedRoutes = [];
    try {
      learnedRoutes = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(learnedRoutes)) learnedRoutes = [];
    } catch (e) {
      learnedRoutes = [];
    }

    let activeTrip = null; // { start: [lng, lat], dest: [lng, lat], coords: [[lng, lat], ...], saved: false }

    function calcDistM(lng1, lat1, lng2, lat2) {
      const rad = Math.PI / 180;
      const dLat = (lat2 - lat1) * 111320;
      const dLng = (lng2 - lng1) * 111320 * Math.cos(((lat1 + lat2) / 2) * rad);
      return Math.hypot(dLat, dLng);
    }

    function calcPathDistM(coords) {
      let total = 0;
      for (let i = 1; i < coords.length; i++) {
        total += calcDistM(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
      }
      return total;
    }

    function encodePolyline(coords, precision) {
      let lastLat = 0, lastLng = 0, result = "";
      const encodeVal = (v) => {
        let val = v < 0 ? ~(v << 1) : (v << 1);
        while (val >= 0x20) {
          result += String.fromCharCode((0x20 | (val & 0x1f)) + 63);
          val >>= 5;
        }
        result += String.fromCharCode(val + 63);
      };
      for (const [lng, lat] of coords) {
        const iLat = Math.round(lat * precision);
        const iLng = Math.round(lng * precision);
        encodeVal(iLat - lastLat);
        encodeVal(iLng - lastLng);
        lastLat = iLat;
        lastLng = iLng;
      }
      return result;
    }

    function persistLearnedRoutes() {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(learnedRoutes.slice(0, 40)));
      if (typeof GAS_URL !== "undefined") {
        fetch(GAS_URL, {
          method: "POST",
          body: JSON.stringify({
            action: "save",
            id: "shared_learned_routes_v1",
            lat: "0",
            lng: "0",
            name: "__VETERAN_ROUTES__",
            memo: JSON.stringify(learnedRoutes.slice(0, 40)),
            staff: (typeof currentUser !== "undefined" && currentUser) ? currentUser : "driver",
            updated: new Date().toLocaleString("ja-JP")
          })
        }).catch(() => {});
      }
    }

    function findMatchingRoute(startLng, startLat, destLng, destLat) {
      let best = null;
      let bestScore = Infinity;
      for (const r of learnedRoutes) {
        if (!r || !Array.isArray(r.coords) || r.coords.length < 3) continue;
        const dStart = calcDistM(startLng, startLat, r.start[0], r.start[1]);
        const dDest = calcDistM(destLng, destLat, r.dest[0], r.dest[1]);
        if (dStart <= 250 && dDest <= 250) {
          const score = dStart + dDest;
          if (score < bestScore) {
            bestScore = score;
            best = r;
          }
        }
      }
      return best;
    }

    function saveCompletedTrip(trip) {
      if (!trip || trip.saved || trip.coords.length < 4) return;
      const totalDist = calcPathDistM(trip.coords);
      if (totalDist < 300) return; // 300m未満の極短距離は除外
      trip.saved = true;

      const fullCoords = [trip.start].concat(trip.coords).concat([trip.dest]);
      // 同じ出発地・目的地ペアの古い学習ルートを置き換え
      learnedRoutes = learnedRoutes.filter(r => {
        if (!r || !r.start || !r.dest) return false;
        const sameStart = calcDistM(trip.start[0], trip.start[1], r.start[0], r.start[1]) <= 250;
        const sameDest = calcDistM(trip.dest[0], trip.dest[1], r.dest[0], r.dest[1]) <= 250;
        return !(sameStart && sameDest);
      });

      learnedRoutes.unshift({
        start: trip.start,
        dest: trip.dest,
        coords: fullCoords,
        distance: Math.round(totalDist),
        updatedAt: Date.now()
      });
      persistLearnedRoutes();
    }

    // GPS移動の自動記録（ナビ中・案内プレビュー後の移動を裏側で記録）
    if (navigator.geolocation && navigator.geolocation.watchPosition) {
      const origWatch = navigator.geolocation.watchPosition.bind(navigator.geolocation);
      navigator.geolocation.watchPosition = function(successCb, errorCb, options) {
        const wrappedSuccess = (pos) => {
          try {
            if (activeTrip && !activeTrip.saved && pos && pos.coords) {
              const lng = pos.coords.longitude;
              const lat = pos.coords.latitude;
              const lastPt = activeTrip.coords[activeTrip.coords.length - 1];
              if (!lastPt || calcDistM(lastPt[0], lastPt[1], lng, lat) >= 25) {
                activeTrip.coords.push([lng, lat]);
              }
              // 目的地から80m以内に到着したらそのルートを自動学習
              if (calcDistM(lng, lat, activeTrip.dest[0], activeTrip.dest[1]) <= 80) {
                saveCompletedTrip(activeTrip);
              }
            }
          } catch (e) {}
          if (typeof successCb === "function") successCb(pos);
        };
        return origWatch(wrappedSuccess, errorCb, options);
      };
    }

    // ルート検索API（OSRM等）をフックして学習済みルートを優先適用
    const origFetch = window.fetch.bind(window);
    window.fetch = async function(input, init) {
      const url = typeof input === "string" ? input : (input && input.url ? input.url : "");
      const routeMatch = url.match(/\/route\/v1\/[^/]+\/([0-9.\-,;]+)/);
      if (routeMatch) {
        const pairs = routeMatch[1].split(";").map(p => p.split(",").map(Number));
        if (pairs.length === 2 && pairs[0].length === 2 && pairs[1].length === 2) {
          const [startLng, startLat] = pairs[0];
          const [destLng, destLat] = pairs[1];

          // 今回の移動を新規記録対象としてセット（リルート途中では出発地を上書きしない）
          if (!activeTrip || activeTrip.saved || calcDistM(destLng, destLat, activeTrip.dest[0], activeTrip.dest[1]) > 250) {
            activeTrip = {
              start: [startLng, startLat],
              dest: [destLng, destLat],
              coords: [[startLng, startLat]],
              saved: false
            };
          }

          // 過去に同じ出発地→目的地を走った記録があればそのルートを即座に返す
          const matched = findMatchingRoute(startLng, startLat, destLng, destLat);
          if (matched) {
            const coords = [[startLng, startLat]].concat(matched.coords.slice(1, -1)).concat([[destLng, destLat]]);
            const dist = calcPathDistM(coords);
            const duration = Math.round(dist / 9.7); // 約35km/h換算

            let geomFormat = "polyline";
            if (url.includes("geometries=geojson")) geomFormat = "geojson";
            else if (url.includes("geometries=polyline6")) geomFormat = "polyline6";

            const geometry = geomFormat === "geojson"
              ? { type: "LineString", coordinates: coords }
              : encodePolyline(coords, geomFormat === "polyline6" ? 1e6 : 1e5);

            const body = {
              code: "Ok",
              routes: [{
                geometry,
                legs: [{
                  steps: [],
                  summary: "いつも通るルート",
                  weight: duration,
                  duration,
                  distance: dist
                }],
                weight_name: "routability",
                weight: duration,
                duration,
                distance: dist
              }],
              waypoints: [
                { location: [startLng, startLat], name: "" },
                { location: [destLng, destLat], name: "" }
              ]
            };

            return new Response(JSON.stringify(body), {
              status: 200,
              headers: { "Content-Type": "application/json" }
            });
          }
        }
      }
      return origFetch(input, init);
    };
  })();
  /* =========================================================
     統合 微調整・登録リスト・ピン・建物・付箋・標識 削除管理モーダル
     ========================================================= */
  const pinManagerModal = document.createElement("div");
  pinManagerModal.id = "rmPinManagerModal";
  pinManagerModal.innerHTML = `
    <div class="rm-layer-head">
      <span style="font-size:16px;font-weight:900;color:#0f172a;">微調整・登録データ削除管理</span>
      <button type="button" id="rmClosePinMgrBtn" style="width:36px;height:36px;border:none;background:none;font-size:24px;cursor:pointer;">✕</button>
    </div>
    <div class="rm-mgr-tabs" id="rmMgrTabs">
      <button type="button" class="rm-mgr-tab active" data-mtab="pins">配達リスト・ピン</button>
      <button type="button" class="rm-mgr-tab" data-mtab="stamps">文字スタンプ</button>
      <button type="button" class="rm-mgr-tab" data-mtab="annos">建物・付箋・標識</button>
    </div>
    <div class="rm-layer-body" id="rmPinMgrBody"></div>
  `;
  document.body.appendChild(pinManagerModal);

  pinManagerModal.querySelectorAll(".rm-mgr-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      mgrActiveTab = tab.dataset.mtab;
      renderPinManagerModal();
    });
  });

  function renderPinManagerModal() {
    ensurePinUids();
    const normalPins = (typeof savedPins !== "undefined" && Array.isArray(savedPins))
      ? savedPins.filter(p => p && !String(p.name || "").startsWith("__"))
      : [];

    let annoEntries = [];
    if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
      mapAnnotations.forEach((item, iIdx) => {
        if (item) {
          annoEntries.push({
            pinIdx: 0,
            itemIdx: iIdx,
            catName: item.type || "annotation",
            item
          });
        }
      });
    }

    const tabs = pinManagerModal.querySelectorAll(".rm-mgr-tab");
    tabs.forEach(t => {
      const k = t.dataset.mtab;
      t.classList.toggle("active", k === mgrActiveTab);
      if (k === "pins") t.textContent = `リスト・ピン (${normalPins.length})`;
      if (k === "stamps") t.textContent = `文字スタンプ (${jutakuBuildings.length})`;
      if (k === "annos") t.textContent = `建物・付箋・標識 (${annoEntries.length})`;
    });

    const body = document.getElementById("rmPinMgrBody");
    let html = "";

    if (mgrActiveTab === "pins") {
      html += `
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <button type="button" id="rmMgrClearAllPinsBtn" style="flex:1.3;border:none;background:#dc2626;color:#ffffff;border-radius:12px;padding:11px 8px;font-size:12.5px;font-weight:900;cursor:pointer;">🗑 配達リストを全消去 (${normalPins.length}件)</button>
          <button type="button" id="rmMgrClearDonePinsBtn" style="flex:1;border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:11px 8px;font-size:12px;font-weight:900;cursor:pointer;">完了済みのみ消去</button>
        </div>
      `;
      if (!normalPins.length) {
        html += `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:28px 0;">登録済みの配達リスト・ピンはありません</div>`;
      } else {
        html += normalPins.map((p, idx) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#f8fafc;border-radius:12px;margin-bottom:8px;gap:8px;">
            <div style="min-width:0;flex:1;">
              <div style="font-size:13.5px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${idx + 1}. ${escapeHtml(p.name || "名称なし")}</div>
            </div>
            <button type="button" data-jump-pin="${escapeHtml(p._rmUid)}" style="border:none;background:#f0fdfa;color:#0d9488;border-radius:8px;padding:6px 9px;font-size:11.5px;font-weight:900;cursor:pointer;flex-shrink:0;">地図へ</button>
            <button type="button" data-del-pin="${escapeHtml(p._rmUid)}" data-del-name="${escapeHtml(p.name || "")}" style="border:none;background:#fee2e2;color:#dc2626;border-radius:8px;padding:6px 11px;font-size:12px;font-weight:900;cursor:pointer;flex-shrink:0;">削除</button>
          </div>
        `).join("");
      }
    } else if (mgrActiveTab === "stamps") {
      html += `
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <button type="button" id="rmMgrAddStampBtn" style="flex:1;border:none;background:#0d9488;color:#ffffff;border-radius:12px;padding:11px 8px;font-size:12.5px;font-weight:900;cursor:pointer;">＋ 新規文字スタンプ登録</button>
          ${jutakuBuildings.length > 0 ? `<button type="button" id="rmMgrClearStampsBtn" style="border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:11px 12px;font-size:12px;font-weight:900;cursor:pointer;">全消去</button>` : ""}
        </div>
      `;
      if (!jutakuBuildings.length) {
        html += `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:28px 0;">登録済みの文字スタンプはありません</div>`;
      } else {
        html += jutakuBuildings.map(b => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#f8fafc;border-radius:12px;margin-bottom:8px;gap:6px;">
            <div style="min-width:0;flex:1;">
              <div style="font-size:13.5px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.name || "（建物名なし）")} <span style="color:#c026d3;">${escapeHtml(b.banchi || "")}</span></div>
              ${b.area ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(b.area)}</div>` : ""}
            </div>
            <button type="button" data-edit-stamp="${escapeHtml(b.id)}" style="border:none;background:#e0f2fe;color:#0369a1;border-radius:8px;padding:6px 9px;font-size:11.5px;font-weight:900;cursor:pointer;flex-shrink:0;">微調整</button>
            <button type="button" data-del-stamp="${escapeHtml(b.id)}" style="border:none;background:#fee2e2;color:#dc2626;border-radius:8px;padding:6px 10px;font-size:11.5px;font-weight:900;cursor:pointer;flex-shrink:0;">削除</button>
          </div>
        `).join("");
      }
    } else if (mgrActiveTab === "annos") {
      html += `
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <button type="button" id="rmMgrMapTapTuneBtn" style="flex:1;border:none;background:#0f172a;color:#ffffff;border-radius:12px;padding:11px 8px;font-size:12px;font-weight:900;cursor:pointer;">👆 地図タップで建物・付箋・標識を削除</button>
        </div>
        <button type="button" id="rmClearAllAnnosBtn" style="width:100%;border:none;background:#dc2626;color:#ffffff;border-radius:12px;padding:12px;font-size:13px;font-weight:900;cursor:pointer;margin-bottom:12px;">🗑 地図上の建物・付箋・標識・マーカーをすべて消去 (${annoEntries.length}件)</button>
      `;
      if (!annoEntries.length) {
        html += `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:24px 0;">保存済みの建物・付箋・標識データはありません</div>`;
      } else {
        html += annoEntries.map((ent, i) => {
          const it = ent.item || {};
          const rawLabel = it.text || it.label || it.name || it.type || ent.catName.replace(/__/g, "");
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#f8fafc;border-radius:12px;margin-bottom:8px;gap:8px;">
              <div style="min-width:0;flex:1;">
                <div style="font-size:13px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${i + 1}. ${escapeHtml(String(rawLabel))}</div>
              </div>
              <button type="button" data-del-anno-p="${ent.pinIdx}" data-del-anno-i="${ent.itemIdx}" style="border:none;background:#fee2e2;color:#dc2626;border-radius:8px;padding:6px 11px;font-size:12px;font-weight:900;cursor:pointer;flex-shrink:0;">削除</button>
            </div>
          `;
        }).join("");
      }
    }

    body.innerHTML = html;

    // イベントバインド（配達リスト・ピン）
    const clearAllPinsBtn = document.getElementById("rmMgrClearAllPinsBtn");
    if (clearAllPinsBtn) {
      clearAllPinsBtn.addEventListener("click", () => {
        if (!normalPins.length) return;
        if (!confirm(`配達リストの登録データ（${normalPins.length}件）をすべて消去しますか？`)) return;
        const cnt = deleteAllDeliveryPins(false);
        if (typeof showLiveToast === "function") showLiveToast(`🗑 ${cnt}件のリストを消去しました`);
        renderPinManagerModal();
      });
    }
    const clearDonePinsBtn = document.getElementById("rmMgrClearDonePinsBtn");
    if (clearDonePinsBtn) {
      clearDonePinsBtn.addEventListener("click", () => {
        const cnt = deleteAllDeliveryPins(true);
        if (typeof showLiveToast === "function") showLiveToast(cnt > 0 ? `🗑 完了済み${cnt}件を消去しました` : "完了済みの項目はありません");
        renderPinManagerModal();
      });
    }
    body.querySelectorAll("[data-jump-pin]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = normalPins.find(p => String(p._rmUid) === String(btn.dataset.jumpPin));
        if (target && typeof map !== "undefined" && map) {
          pinManagerModal.style.display = "none";
          map.flyTo({ center: [target.lng, target.lat], zoom: 18, duration: 450 });
        }
      });
    });
    body.querySelectorAll("[data-del-pin]").forEach(btn => {
      btn.addEventListener("click", () => {
        deletePinByRef(btn.dataset.delPin, btn.dataset.delName);
        renderPinManagerModal();
      });
    });

    // イベントバインド（文字スタンプ）
    const addStampBtn = document.getElementById("rmMgrAddStampBtn");
    if (addStampBtn) {
      addStampBtn.addEventListener("click", () => {
        pinManagerModal.style.display = "none";
        startJutakuRegisterMode();
      });
    }
    const clearStampsBtn = document.getElementById("rmMgrClearStampsBtn");
    if (clearStampsBtn) {
      clearStampsBtn.addEventListener("click", () => {
        if (!confirm("登録済みの文字スタンプをすべて削除しますか？")) return;
        jutakuBuildings = [];
        saveJutakuStamps();
        renderJutakuStampElements();
        renderPinManagerModal();
      });
    }
    body.querySelectorAll("[data-edit-stamp]").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = jutakuBuildings.find(b => String(b.id) === String(btn.dataset.editStamp));
        if (!st) return;
        if (!isJutakuOn) {
          isJutakuOn = true;
          document.getElementById("rmJutakuBtn").classList.add("active");
          document.getElementById("rmJutakuState").textContent = "ON";
          document.body.classList.add("jutaku-map-on");
          updateJutakuStampPositions();
        }
        if (typeof map !== "undefined" && map) {
          map.flyTo({ center: [st.lng, st.lat], zoom: 18.2, duration: 350 });
        }
        openJutakuInputModal([st.lng, st.lat], st);
      });
    });
    body.querySelectorAll("[data-del-stamp]").forEach(btn => {
      btn.addEventListener("click", () => {
        jutakuBuildings = jutakuBuildings.filter(b => String(b.id) !== String(btn.dataset.delStamp));
        saveJutakuStamps();
        renderJutakuStampElements();
        renderPinManagerModal();
      });
    });

    // イベントバインド（建物・付箋・標識）
    const mapTapTuneBtn = document.getElementById("rmMgrMapTapTuneBtn");
    if (mapTapTuneBtn) {
      mapTapTuneBtn.addEventListener("click", () => {
        pinManagerModal.style.display = "none";
        startFineTuneMode();
      });
    }
    body.querySelectorAll("[data-del-anno-p]").forEach(btn => {
      btn.addEventListener("click", () => {
        const iIdx = Number(btn.dataset.delAnnoI);
        if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations) && iIdx >= 0 && iIdx < mapAnnotations.length) {
          mapAnnotations.splice(iIdx, 1);
          syncAllPinViews(true);
        }
        renderPinManagerModal();
      });
    });
    const clearAnnoBtn = document.getElementById("rmClearAllAnnosBtn");
    if (clearAnnoBtn) {
      clearAnnoBtn.addEventListener("click", () => {
        if (!confirm("地図上の建物・付箋・標識・道路をすべて消去しますか？")) return;
        if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
          mapAnnotations.length = 0;
        }
       syncAllPinViews(true);
        if (typeof showLiveToast === "function") showLiveToast("🗑 地図上の建物・付箋・標識を消去しました");
        renderPinManagerModal();
      });
    }
  }

  function openPinManagerModal(initialTab) {
    if (initialTab) mgrActiveTab = initialTab;
    renderPinManagerModal();
    pinManagerModal.style.display = "flex";
  }

  document.getElementById("rmClosePinMgrBtn").addEventListener("click", () => {
    pinManagerModal.style.display = "none";
  });

  /* =========================================================
     左下スケール・交通情報 & ルート検索パターンバー
     ========================================================= */
  const bottomLeft = document.createElement("div");
  bottomLeft.id = "rmBottomLeftHud";
  bottomLeft.innerHTML = `
    <div class="rm-scale-wrap">
      <div id="rmZoomText">15.7</div>
      <div id="rmScaleText">200 m</div>
      <div class="rm-scale-line"></div>
    </div>
    <button type="button" id="rmTrafficBtn" class="rm-traffic-pill">交通情報 OFF</button>
  `;
  document.body.appendChild(bottomLeft);

  const routePatternBar = document.createElement("div");
  routePatternBar.id = "rmRoutePatternBar";
  routePatternBar.innerHTML = `
    <div class="rm-rp-header">
      <button type="button" id="rmRpBackBtn" class="rm-rp-back" title="戻る">‹</button>
      <span class="rm-rp-title">ルート検索結果</span>
      <span style="width:28px;"></span>
    </div>
    <div class="rm-rp-tabs" id="rmRpTabsContainer"></div>
  `;
  document.body.appendChild(routePatternBar);

  document.getElementById("rmRpBackBtn").addEventListener("click", () => {
    const cancelBtn = document.getElementById("cancelPreviewBtn") || document.getElementById("closePreviewBtn");
    if (cancelBtn) {
      cancelBtn.click();
    } else {
      const pb = document.getElementById("routePreviewBar");
      if (pb) pb.style.display = "none";
      document.body.classList.remove("route-preview-active");
    }
    routeCandidates = [];
  });

  async function loadAlternativeRoutes() {
    const tabsBox = document.getElementById("rmRpTabsContainer");
    if (!tabsBox) return;

    const etaEl = document.querySelector("#routePreviewBar .preview-eta-time");
    const subEl = document.querySelector("#routePreviewBar .preview-eta-sub");
    const baseTimeTxt = etaEl ? etaEl.textContent.trim() : "案内ルート";
    const baseDistTxt = subEl ? subEl.textContent.trim() : "";

    let startCoord = null;
    let destCoord = (typeof currentRouteDest !== "undefined" && Array.isArray(currentRouteDest)) ? currentRouteDest : null;
    if (typeof lastUserPos !== "undefined" && Array.isArray(lastUserPos)) startCoord = lastUserPos;
    else if (typeof userPos !== "undefined" && Array.isArray(userPos)) startCoord = userPos;
    else if (typeof map !== "undefined" && map) {
      const c = map.getCenter();
      startCoord = [c.lng, c.lat];
    }

    routeCandidates = [{ label: "推奨", timeText: baseTimeTxt, distText: baseDistTxt, routeObj: null }];

    if (startCoord && destCoord) {
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${startCoord[0]},${startCoord[1]};${destCoord[0]},${destCoord[1]}?overview=full&geometries=geojson&alternatives=true&steps=true`;
        const res = await fetch(url);
        const data = await res.json();
        if (data && Array.isArray(data.routes) && data.routes.length > 0) {
          const labels = ["推奨", "距離", "別ルート"];
          routeCandidates = data.routes.slice(0, 3).map((r, idx) => {
            const mins = Math.max(1, Math.round(r.duration / 60));
            const km = r.distance >= 1000 ? `${(r.distance / 1000).toFixed(1)}km` : `${Math.round(r.distance)}m`;
            return {
              label: labels[idx] || `候補${idx + 1}`,
              timeText: `${mins}分`,
              distText: km,
              routeObj: r
            };
          });
        }
      } catch (e) {}
    }

    selectedCandidateIdx = 0;
    renderRoutePatternTabs();
  }

  function renderRoutePatternTabs() {
    const tabsBox = document.getElementById("rmRpTabsContainer");
    if (!tabsBox) return;
    tabsBox.style.gridTemplateColumns = `repeat(${Math.max(1, routeCandidates.length)}, 1fr)`;
    tabsBox.innerHTML = routeCandidates.map((c, idx) => `
      <button type="button" class="rm-rp-tab ${idx === selectedCandidateIdx ? "active" : ""}" data-ridx="${idx}">
        <span class="rm-rp-tab-lbl">${c.label}</span>
        <span class="rm-rp-tab-time">${c.timeText}</span>
        <span class="rm-rp-tab-dist">${c.distText}</span>
      </button>
    `).join("");

    tabsBox.querySelectorAll(".rm-rp-tab").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedCandidateIdx = Number(btn.dataset.ridx);
        renderRoutePatternTabs();
        const chosen = routeCandidates[selectedCandidateIdx];
        if (!chosen) return;

        const etaEl = document.querySelector("#routePreviewBar .preview-eta-time");
        const subEl = document.querySelector("#routePreviewBar .preview-eta-sub");
        if (etaEl && chosen.timeText) etaEl.textContent = chosen.timeText;
        if (subEl && chosen.distText) subEl.textContent = `残り ${chosen.distText}`;

        if (chosen.routeObj && typeof map !== "undefined" && map) {
          const geo = { type: "Feature", geometry: chosen.routeObj.geometry };
          ["route", "route-source", "nav-route", "preview-route"].forEach(srcId => {
            const src = map.getSource(srcId);
            if (src && typeof src.setData === "function") src.setData(geo);
          });
          if (typeof currentRouteData !== "undefined") window.currentRouteData = chosen.routeObj;
        }
      });
    });
  }

  const dock = document.getElementById("mainBottomDock");
  const origInput = document.getElementById("searchInput");

  if (dock) {
    const cleanPanel = document.createElement("div");
    cleanPanel.id = "rmCleanPanel";
    cleanPanel.innerHTML = `
      <div class="rm-4icon-grid">
        <button type="button" class="rm-5icon-btn" id="rmCleanAddrBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="#14b8a6"><path d="M3 17h6v-4h6V9h6v10H3v-2zm2-8h4V5H5v4z"/></svg>
          <span>住所・番地</span>
        </button>
        <button type="button" class="rm-5icon-btn" id="rmCleanZipBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.6"><line x1="4" y1="5" x2="20" y2="5"></line><line x1="4" y1="10" x2="20" y2="10"></line><line x1="12" y1="10" x2="12" y2="21"></line></svg>
          <span>郵便番号</span>
        </button>
        <button type="button" class="rm-5icon-btn" id="rmCleanQrBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.2"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/></svg>
          <span>伝票読取</span>
        </button>
        <button type="button" class="rm-5icon-btn" id="rmCleanMyDelivBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="#14b8a6"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>マイ宅配</span>
        </button>
      </div>
      <div class="rm-deliv-header">
        <span class="rm-deliv-title">配達地点</span>
        <button type="button" id="rmCleanRouteBtn" class="rm-route-btn"><span>⇄</span><span>ルート検索</span></button>
      </div>
      <div class="rm-stats-card" id="rmCleanStatsCard">
        <div>完了率 <span class="rate-val" id="rmRateVal">0 %</span></div>
        <div class="cnt-group">
          <span>未配 <b id="rmUnfinVal">0</b></span>
          <span>不在 <b id="rmAbsentVal">0</b></span>
          <span>完了 <b id="rmCompVal">0</b></span>
        </div>
      </div>
    `;
    dock.appendChild(cleanPanel);

    const dragArea = dock.querySelector(".dock-drag-area");
    let touchStartY = 0;
    if (dragArea) {
      dragArea.addEventListener("click", () => {
        const collapsed = dock.classList.toggle("collapsed");
        document.body.classList.toggle("dock-collapsed", collapsed);
      });
      dragArea.addEventListener("touchstart", (e) => { touchStartY = e.touches[0].clientY; }, { passive: true });
      dragArea.addEventListener("touchend", (e) => {
        const diff = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(diff) > 20) {
          const shouldCollapse = diff > 0;
          dock.classList.toggle("collapsed", shouldCollapse);
          document.body.classList.toggle("dock-collapsed", shouldCollapse);
        }
      }, { passive: true });
    }
  }

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest("button");
    if (!btn || btn.id === "rmNavCompleteBtn") return;
    const txt = btn.textContent || "";
    if (txt.includes("配達完了にする")) {
      const sheet = btn.closest(".modal-sheet, [id*='Sheet'], [id*='Modal'], div");
      let label = "配達完了";
      if (sheet && typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
        const matched = savedPins.find(p => p && !String(p.name || "").startsWith("__") && p.name && sheet.textContent.includes(p.name));
        if (matched) label = matched.name;
      }
      recordDeliveryCompletion(label);
    }
  });

  const navHudBottom = document.getElementById("navHudBottom");
  if (navHudBottom) {
    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.id = "rmNavCompleteBtn";
    doneBtn.className = "rm-nav-done-btn";
    doneBtn.textContent = "✓ 宅配完了";

    const endBtn = document.getElementById("endNavBtn");
    if (endBtn && endBtn.parentNode === navHudBottom) {
      navHudBottom.insertBefore(doneBtn, endBtn);
    } else {
      navHudBottom.appendChild(doneBtn);
    }

    doneBtn.addEventListener("click", () => {
      let completedLabel = "配達先";

      if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
        let targetPin = null;
        const dest = (typeof currentRouteDest !== "undefined" && currentRouteDest) ? currentRouteDest : null;

        if (dest && Array.isArray(dest)) {
          let bestDist = Infinity;
          savedPins.forEach(p => {
            if (!p || String(p.name || "").startsWith("__")) return;
            const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
            if (m.completed) return;
            const d = Math.hypot((p.lng - dest[0]), (p.lat - dest[1]));
            if (d < bestDist) { bestDist = d; targetPin = p; }
          });
        }
        if (!targetPin) {
          targetPin = savedPins.find(p => {
            if (!p || String(p.name || "").startsWith("__")) return false;
            const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
            return !m.completed;
          });
        }

        if (targetPin) {
          completedLabel = targetPin.name || "配達先";
          const memoStr = String(targetPin.memo || "");
          if (!memoStr.includes("[DONE]")) {
            targetPin.memo = memoStr ? `${memoStr} [DONE]` : "[DONE]";
          }
          if (typeof savePinsToStorage === "function") savePinsToStorage();
          if (typeof renderSavedPins === "function") renderSavedPins();
        }
      }

      recordDeliveryCompletion(completedLabel);

      if (typeof showLiveToast === "function") {
        showLiveToast(`✅ 社員コード ${currentEmpId}：「${completedLabel}」を完了記録しました`);
      }

      const endNavBtn = document.getElementById("endNavBtn");
      if (endNavBtn) endNavBtn.click();
    });
  }

  /* =========================================================
     マイ宅配モーダル
     ========================================================= */
  const myTakuhaiModal = document.createElement("div");
  myTakuhaiModal.id = "rmMyTakuhaiModal";
  myTakuhaiModal.innerHTML = `
    <div class="rm-layer-head">
      <span style="font-size:16px;font-weight:900;color:#0f172a;">マイ宅配・日別完了記録</span>
      <button type="button" id="rmCloseTakuhaiBtn" style="width:36px;height:36px;border:none;background:none;font-size:24px;cursor:pointer;">✕</button>
    </div>
    <div class="rm-layer-body">
      <div class="rm-gray-box" style="margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:12px;font-weight:800;color:#475569;">ログイン中の社員コード</span>
          <span id="rmLoginSyncBadge" style="font-size:11px;font-weight:900;color:#0d9488;background:#f0fdfa;padding:2px 8px;border-radius:999px;">自動連動中</span>
        </div>
        <div id="rmStaffCodeChips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;"></div>
        <div style="display:flex;gap:8px;">
          <input type="text" id="rmEmpIdInput" placeholder="社員コード" style="flex:1;height:38px;border:1.5px solid #cbd5e1;border-radius:10px;padding:0 12px;font-size:14px;font-weight:800;background:#ffffff;" />
          <button type="button" id="rmSaveEmpIdBtn" style="border:none;background:#0d9488;color:#ffffff;border-radius:10px;padding:0 14px;font-size:12px;font-weight:900;cursor:pointer;">切替</button>
        </div>
      </div>

      <div id="rmTakuhaiSummaryCard" style="background:linear-gradient(135deg,#0f172a,#1e293b);color:#ffffff;border-radius:18px;padding:18px;margin-bottom:16px;"></div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin:14px 0 8px;">
        <span style="font-size:14px;font-weight:900;color:#0f172a;">日別 完了件数一覧（社員コード：<span id="rmEmpTitleBadge"></span>）</span>
        <button type="button" id="rmAddManualCountBtn" style="border:none;background:#f0fdfa;color:#0d9488;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:900;cursor:pointer;">＋1件手動追加</button>
      </div>
      <div id="rmTakuhaiDailyList"></div>

      <div class="rm-sec-title">本日の完了履歴</div>
      <div id="rmTakuhaiTodayLogs"></div>
    </div>
  `;
  document.body.appendChild(myTakuhaiModal);

  function renderMyTakuhaiModal() {
    const ctx = syncEmployeeFromApp();
    const emp = currentEmpId || "未ログイン";
    document.getElementById("rmEmpIdInput").value = emp;
    document.getElementById("rmEmpTitleBadge").textContent = emp;

    const badge = document.getElementById("rmLoginSyncBadge");
    badge.textContent = ctx.activeCode ? `ログイン中: ${ctx.activeCode}` : "社員コード連動";

    const chipsBox = document.getElementById("rmStaffCodeChips");
    if (ctx.codes.length > 0) {
      chipsBox.innerHTML = ctx.codes.map(c => `
        <button type="button" data-pick-emp="${escapeHtml(c)}" style="border:1.5px solid ${String(c) === String(emp) ? "#0d9488" : "#cbd5e1"};background:${String(c) === String(emp) ? "#f0fdfa" : "#ffffff"};color:${String(c) === String(emp) ? "#0d9488" : "#334155"};border-radius:999px;padding:4px 10px;font-size:12px;font-weight:900;cursor:pointer;">
          ${escapeHtml(c)}${String(c) === String(ctx.activeCode) ? " (ログイン中)" : ""}
        </button>
      `).join("");
      chipsBox.querySelectorAll("[data-pick-emp]").forEach(b => {
        b.addEventListener("click", () => {
          manualOverrideEmp = (b.dataset.pickEmp !== ctx.activeCode);
          currentEmpId = b.dataset.pickEmp;
          localStorage.setItem("rm_employee_id", currentEmpId);
          renderMyTakuhaiModal();
        });
      });
    } else {
      chipsBox.innerHTML = "";
    }

    const myLogs = deliveryLogs.filter(x => String(x.empId) === String(emp));
    const today = getTodayStr();
    const todayLogs = myLogs.filter(x => x.date === today);

    document.getElementById("rmTakuhaiSummaryCard").innerHTML = `
      <div style="font-size:12px;color:#94a3b8;font-weight:800;">社員コード：${escapeHtml(emp)} ${ctx.activeName ? `（${escapeHtml(ctx.activeName)}）` : ""}</div>
      <div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:8px;">
        <div>
          <span style="font-size:13px;font-weight:800;color:#cbd5e1;">本日（${today}）</span>
          <div style="font-size:36px;font-weight:900;color:#2dd4bf;line-height:1.15;margin-top:2px;">${todayLogs.length}<span style="font-size:16px;color:#ffffff;margin-left:4px;">件完了</span></div>
        </div>
        <div style="text-align:right;">
          <span style="font-size:11px;color:#94a3b8;">累計完了</span>
          <div style="font-size:20px;font-weight:900;color:#ffffff;">${myLogs.length} 件</div>
        </div>
      </div>
    `;

    const byDate = {};
    myLogs.forEach(item => {
      byDate[item.date] = (byDate[item.date] || 0) + 1;
    });
    if (!byDate[today]) byDate[today] = 0;

    const sortedDates = Object.keys(byDate).sort((a, b) => b.localeCompare(a));
    document.getElementById("rmTakuhaiDailyList").innerHTML = sortedDates.map(dt => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#f8fafc;border-radius:12px;margin-bottom:8px;">
        <div>
          <div style="font-size:14px;font-weight:900;color:#0f172a;">${dt}${dt === today ? "（今日）" : ""}</div>
          <div style="font-size:11px;font-weight:700;color:#64748b;">社員コード：${escapeHtml(emp)}</div>
        </div>
        <div style="font-size:18px;font-weight:900;color:#0d9488;">${byDate[dt]} <span style="font-size:12px;color:#334155;">件</span></div>
      </div>
    `).join("");

    const logBox = document.getElementById("rmTakuhaiTodayLogs");
    if (!todayLogs.length) {
      logBox.innerHTML = `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:20px 0;">本日の完了履歴はまだありません</div>`;
    } else {
      logBox.innerHTML = todayLogs.map(l => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px;border-bottom:1px solid #f1f5f9;font-size:13px;font-weight:700;color:#1e293b;">
          <span>✅ ${escapeHtml(l.label)}</span>
          <span style="color:#64748b;font-size:12px;">${escapeHtml(l.time)}</span>
        </div>
      `).join("");
    }
  }

  function openMyTakuhaiModal() {
    manualOverrideEmp = false;
    renderMyTakuhaiModal();
    myTakuhaiModal.style.display = "flex";
  }

  document.getElementById("rmCloseTakuhaiBtn").addEventListener("click", () => {
    myTakuhaiModal.style.display = "none";
  });
  document.getElementById("rmSaveEmpIdBtn").addEventListener("click", () => {
    const val = document.getElementById("rmEmpIdInput").value.trim();
    if (!val) return;
    manualOverrideEmp = true;
    currentEmpId = val;
    localStorage.setItem("rm_employee_id", currentEmpId);
    renderMyTakuhaiModal();
  });
  document.getElementById("rmAddManualCountBtn").addEventListener("click", () => {
    recordDeliveryCompletion("手動カウント追加");
    renderMyTakuhaiModal();
  });

  /* =========================================================
     最下部 4タブバー
     ========================================================= */
  const tabBar = document.createElement("nav");
  tabBar.id = "rmBottomTabBar";
  tabBar.innerHTML = `
    <button type="button" class="rm-tab-item active" data-tab="map">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>
      <span>地図</span>
    </button>
    <button type="button" class="rm-tab-item" data-tab="list">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
      <span>配達リスト</span>
    </button>
    <button type="button" class="rm-tab-item" data-tab="record">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
      <span>記録</span>
    </button>
    <button type="button" class="rm-tab-item" data-tab="settings">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
      <span>設定</span>
    </button>
  `;
  document.body.appendChild(tabBar);

  /* =========================================================
     レイヤー・微調整・削除統合モーダル
     ========================================================= */
  const layerModal = document.createElement("div");
  layerModal.id = "rmLayerModal";
  layerModal.innerHTML = `
    <div class="rm-layer-head">
      <span style="font-size:16px;font-weight:900;color:#0f172a;">レイヤー・微調整・地図編集</span>
      <button type="button" id="rmCloseLayerBtn" style="width:36px;height:36px;border:none;background:none;font-size:24px;cursor:pointer;">✕</button>
    </div>
    <div class="rm-layer-body">
      <div class="rm-sec-title">地図の種類</div>
      <div class="rm-gray-box">
        <div class="rm-grid-3" id="rmTypeGrp">
          <button type="button" class="rm-opt-btn selected" data-type="normal"><div class="rm-thumb" style="background:#e8f0e8;">🗺️</div><span class="rm-opt-label">通常地図</span></button>
          <button type="button" class="rm-opt-btn" data-type="address"><div class="rm-thumb" style="background:#f3e8ff;">🏘️</div><span class="rm-opt-label">住宅地図</span></button>
          <button type="button" class="rm-opt-btn" data-type="satellite"><div class="rm-thumb" style="background:#1e293b;">🛰️</div><span class="rm-opt-label">航空写真</span></button>
        </div>
      </div>

      <div class="rm-sec-title">微調整・削除（図形・建物・付箋・マーカー・標識・文字スタンプ）</div>
      <div class="rm-gray-box">
        <div style="margin-bottom:8px;">
          <button type="button" class="rm-finetune-hero-btn" id="rmLayerFineTuneBtn" style="width:100%;">
            <span style="font-size:22px;">🛠️</span>
            <span style="font-size:13px;font-weight:900;color:#0d9488;">微調整モード開始（✕ボタンで削除・移動）</span>
            <span style="font-size:10.5px;font-weight:700;color:#475569;">図形・付箋・ペン線・建物の移動と✕個別削除</span>
          </button>
        </div>
        <div class="rm-grid-4">
          <button type="button" class="rm-opt-btn" id="rmLayerJutakuRegBtn"><div class="rm-thumb" style="background:#f0fdfa;">🏠</div><span class="rm-opt-label">文字スタンプ<br>番地登録</span></button>
          <button type="button" class="rm-opt-btn" data-draw="building"><div class="rm-thumb" style="background:#dbeafe;">🏢</div><span class="rm-opt-label">建物図形<br>(航空写真)</span></button>
          <button type="button" class="rm-opt-btn" data-draw="sticky"><div class="rm-thumb" style="background:#fef9c3;font-size:12px;">テキスト</div><span class="rm-opt-label">付箋<br>追加・削除</span></button>
          <button type="button" class="rm-opt-btn" data-draw="marker"><div class="rm-thumb">🖍️</div><span class="rm-opt-label">マーカー<br>追加・削除</span></button>
          <button type="button" class="rm-opt-btn rm-admin-only" data-draw="road"><div class="rm-thumb" style="background:#e0f2fe;">🛣️</div><span class="rm-opt-label">道路作成</span></button>
          <button type="button" class="rm-opt-btn rm-admin-only" data-draw="speedzone"><div class="rm-thumb" style="background:#fee2e2;color:#dc2626;font-size:14px;">30</div><span class="rm-opt-label">速度設定</span></button>
          <button type="button" class="rm-opt-btn rm-admin-only" data-draw="stamp"><div class="rm-thumb" style="background:#fef3c7;">🚸</div><span class="rm-opt-label">標識・スタンプ</span></button>
        </div>
      </div>

      <div class="rm-sec-title">地図の色</div>
      <div class="rm-gray-box">
        <div class="rm-grid-3" id="rmThemeGrp">
          <button type="button" class="rm-opt-btn selected" data-theme="auto"><div class="rm-thumb" style="background:linear-gradient(135deg,#f8fafc 50%,#0f172a 50%);"></div><span class="rm-opt-label">自動（案内時夜）</span></button>
          <button type="button" class="rm-opt-btn" data-theme="day"><div class="rm-thumb" style="background:#f8fafc;">☀️</div><span class="rm-opt-label">昼</span></button>
          <button type="button" class="rm-opt-btn" data-theme="night"><div class="rm-thumb" style="background:#0f172a;">🌙</div><span class="rm-opt-label">夜</span></button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(layerModal);

  function openLayerModalWithRoleCheck() {
    const admin = checkIsAdminMode();
    layerModal.querySelectorAll(".rm-admin-only").forEach(el => {
      el.style.display = admin ? "flex" : "none";
    });
    layerModal.style.display = "flex";
  }

  document.getElementById("rmLayerFineTuneBtn").addEventListener("click", () => {
    layerModal.style.display = "none";
    const db = document.getElementById("drawModeBtn");
    if (db) db.click();
    setTimeout(() => {
      const fineBtn = document.getElementById("toggleFineAdjustBtn");
      if (fineBtn && fineBtn.textContent.includes("OFF")) {
        fineBtn.click();
      }
    }, 60);
  });

  document.getElementById("rmLayerJutakuRegBtn").addEventListener("click", () => {
    layerModal.style.display = "none";
    startJutakuRegisterMode();
  });

  /* =========================================================
     検索オーバーレイ画面
     ========================================================= */
  const searchScreen = document.createElement("div");
  searchScreen.id = "rmSearchOverlayScreen";
  searchScreen.innerHTML = `
    <div class="rm-so-top">
      <button type="button" id="rmSoBackBtn" class="rm-so-side-btn" title="戻る">‹</button>
      <form id="rmSoForm" class="rm-so-pill" action="javascript:void(0);">
        <input type="search" id="rmSoInput" placeholder="アパート名・番地・住所で検索" enterkeyhint="search" autocomplete="off" />
        <button type="button" id="rmSoMicBtn" style="border:none;background:none;padding:2px;cursor:pointer;display:flex;align-items:center;" title="音声入力">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="#0f172a">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5-3c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
          </svg>
        </button>
      </form>
      <button type="button" id="rmSoClearBtn" class="rm-so-side-btn" style="font-size:20px;" title="閉じる/クリア">✕</button>
    </div>
    <div class="rm-so-4grid">
      <button type="button" class="rm-so-qbtn" data-hint="アパート名・番地・住所で検索">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#14b8a6"><path d="M3 17h6v-4h6V9h6v10H3v-2zm2-8h4V5H5v4z"/></svg>
        <span>住所・番地</span>
      </button>
      <button type="button" class="rm-so-qbtn" data-hint="郵便番号を入力（例: 049-5721）">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.6"><line x1="4" y1="5" x2="20" y2="5"></line><line x1="4" y1="10" x2="20" y2="10"></line><line x1="12" y1="10" x2="12" y2="21"></line></svg>
        <span>郵便番号</span>
      </button>
      <button type="button" class="rm-so-qbtn" id="rmSoQrBtn">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.2"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/></svg>
        <span>伝票読取</span>
      </button>
      <button type="button" class="rm-so-qbtn" id="rmSoMyDelivBtn">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#14b8a6"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
        <span>マイ宅配</span>
      </button>
    </div>