  function deduplicatePins(pinList) {
    if (!Array.isArray(pinList)) return [];
    const seen = new Map();
    for (const p of pinList) {
      if (!p) continue;
     if (
        p.name === ANNOTATION_PIN_NAME ||
        p.id === "shared_annotations_v1" ||
        p.name === JUTAKU_STAMP_PIN_NAME ||
        p.id === "shared_jutaku_stamps_v1" ||
       (p.name && (String(p.name || "").startsWith(LIVE_LOCATION_PREFIX) || String(p.name || "").startsWith(DISPATCH_CMD_PREFIX) || String(p.name || "").startsWith(ADHOC_COMPLETE_PREFIX)))
      ) {
        seen.set(String(p.id || p.name), p);
        continue;
      }
      const meta = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
      const normAddr = String(p.name || meta.address || "").replace(/\s+/g, "").trim();
      const normRoom = String(meta.room || "").replace(/\s+/g, "").trim();
      const statusKey = meta.completed ? "1" : "0";
      const staffKey = String(meta.assignee || p.staff || "全員").trim();
      const key = normAddr ? `${normAddr}_${normRoom}_${statusKey}_${staffKey}` : String(p.id || Math.random());

      seen.set(key, p);
    }
    return Array.from(seen.values());
  }

   function escapeHtml(str) {
     if (str == null) return "";
     return String(str)
       .replace(/&/g, "&amp;")
       .replace(/</g, "&lt;")
       .replace(/>/g, "&gt;")
       .replace(/"/g, "&quot;")
       .replace(/'/g, "&#39;");
   }

   function parsePinExtra(memoRaw) {
     if (!memoRaw) return { text: "" };
     const idx = memoRaw.indexOf("||JSON:");
     if (idx === -1) return { text: memoRaw };
     try {
       return { text: memoRaw.slice(0, idx), ...JSON.parse(memoRaw.slice(idx + 7)) };
     } catch (e) { return { text: memoRaw }; }
   }

   function renderPinsOnMap() {
     if (!map) return;
     pinMarkers.forEach(m => m.remove());
     pinMarkers = [];
     groupedPins = [];

     savedPins.forEach(pin => {
       const lat = parseFloat(pin.lat);
       const lng = parseFloat(pin.lng);
       if (isNaN(lat) || isNaN(lng)) return;

       const existing = groupedPins.find(g => calcDistanceMeters(lat, lng, g.lat, g.lng) < 12);
       if (existing) existing.items.push(pin);
       else groupedPins.push({ lat, lng, num: groupedPins.length + 1, items: [pin] });
     });

     groupedPins.forEach(group => {
       const allDone = group.items.every(it => parsePinExtra(it.memo).completed);
       const el = document.createElement("div");
       el.className = "num-badge-pin" + (allDone ? " done" : "");
       el.textContent = allDone ? "✓" : group.num;

       const marker = new maplibregl.Marker({ element: el }).setLngLat([group.lng, group.lat]).addTo(map);
       marker.getElement().addEventListener("click", (ev) => {
         ev.stopPropagation();

         if (isAdminMode && watchedStaffCode && adminPickMode === "transfer_dest") {
           const first = group.items[0];
           sendRouteTransferToStaff(watchedStaffCode, group.lat, group.lng, first.name || "指定配達先");
           return;
         }

         selectFeaturedGroup(group);
         openDeliveryCardSheet(group);
       });
       pinMarkers.push(marker);
     });

     if (groupedPins.length > 0) selectFeaturedGroup(groupedPins[groupedPins.length - 1]);
   }

   function openDeliveryCardSheet(group) {
     closeSheets();
     const first = group.items[0];
     const firstMeta = parsePinExtra(first.memo);
     const allDone = group.items.every(it => parsePinExtra(it.memo).completed);

     document.getElementById("cardBuildingName").innerHTML = `${escapeHtml(first.name || "名称未設定")}` +
      (firstMeta.assignee ? `<span class="assignee-pill">👤 担当: ${escapeHtml(firstMeta.assignee)}</span>` : `<span class="assignee-pill">👤 担当: 全員</span>`);
     const _pLat = Number(group.lat || first.lat);
     const _pLng = Number(group.lng || first.lng);
     let _lotAddr = "";
     if (!Number.isNaN(_pLat) && !Number.isNaN(_pLng)) {
       let _bestD = 35;
       if (typeof jutakuBuildings !== "undefined" && Array.isArray(jutakuBuildings)) {
         for (const _b of jutakuBuildings) {
           if (!_b) continue;
           const _d = calcDistanceMeters(_pLat, _pLng, Number(_b.lat), Number(_b.lng));
           const _cand = [_b.area, _b.name, _b.banchi].map(s => String(s || "").trim()).filter(Boolean).join(" ");
           if (!Number.isNaN(_d) && _d <= _bestD && _cand && (_b.banchi || /\d/.test(_cand))) {
             _bestD = _d;
             _lotAddr = _cand;
           }
         }
       }
       if (!_lotAddr && typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
         for (const _a of mapAnnotations) {
           if (!_a || _a.type !== "building" || !_a.address) continue;
           const _aLat = Number(_a.centerLat || (_a.coords && _a.coords[0] && _a.coords[0][1]));
           const _aLng = Number(_a.centerLng || (_a.coords && _a.coords[0] && _a.coords[0][0]));
           const _d = calcDistanceMeters(_pLat, _pLng, _aLat, _aLng);
           if (!Number.isNaN(_d) && _d <= _bestD) {
             _bestD = _d;
             _lotAddr = String(_a.address).trim();
           }
         }
       }
     }
     const _baseAddr = String(firstMeta.address || "").trim();
     const _finalAddr = !_lotAddr ? _baseAddr : (!_baseAddr ? _lotAddr : (_lotAddr.includes(_baseAddr) ? _lotAddr : `${_baseAddr} ${_lotAddr}`));
     const _pLat = Number(group.lat || first.lat);
     const _pLng = Number(group.lng || first.lng);
     let _lotAddr = "";
     if (!Number.isNaN(_pLat) && !Number.isNaN(_pLng)) {
       let _bestD = 35;
       if (typeof jutakuBuildings !== "undefined" && Array.isArray(jutakuBuildings)) {
         for (const _b of jutakuBuildings) {
           if (!_b) continue;
           const _d = calcDistanceMeters(_pLat, _pLng, Number(_b.lat), Number(_b.lng));
           const _cand = [_b.area, _b.name, _b.banchi].map(s => String(s || "").trim()).filter(Boolean).join(" ");
           if (!Number.isNaN(_d) && _d <= _bestD && _cand && (_b.banchi || /\d/.test(_cand))) {
             _bestD = _d;
             _lotAddr = _cand;
           }
         }
       }
       if (!_lotAddr && typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
         for (const _a of mapAnnotations) {
           if (!_a || _a.type !== "building" || !_a.address) continue;
           const _aLat = Number(_a.centerLat || (_a.coords && _a.coords[0] && _a.coords[0][1]));
           const _aLng = Number(_a.centerLng || (_a.coords && _a.coords[0] && _a.coords[0][0]));
           const _d = calcDistanceMeters(_pLat, _pLng, _aLat, _aLng);
           if (!Number.isNaN(_d) && _d <= _bestD) {
             _bestD = _d;
             _lotAddr = String(_a.address).trim();
           }
         }
       }
     }
     const _baseAddr = String(firstMeta.address || "").trim();
     const _finalAddr = !_lotAddr ? _baseAddr : (!_baseAddr ? _lotAddr : (_lotAddr.includes(_baseAddr) ? _lotAddr : `${_baseAddr} ${_lotAddr}`));
     document.getElementById("cardAddressTitle").textContent = _finalAddr || "住所未登録";
     document.getElementById("cardFacilityText").textContent = firstMeta.facility ? `🏢 ${firstMeta.facility}` : "";

     document.getElementById("cardPreviewNavBtn").onclick = () => openRoutePreview(group.lat, group.lng, first.name || "目的地");
     document.getElementById("cardMovePinBtn").onclick = () => startMovePinMode(group);
     document.getElementById("addMoreRoomBtn").onclick = () => {
       openPinEditModal(null, group.lat, group.lng, {
         name: first.name,
         address: firstMeta.address,
         facility: firstMeta.facility,
         assignee: firstMeta.assignee || ""
       });
     };

     const compBtn = document.getElementById("cardCompleteToggleBtn");
     if (allDone) {
       compBtn.textContent = "↩ 未配達に戻す（配達完了済み）";
       compBtn.classList.add("completed");
     } else {
       compBtn.textContent = "✅ 配達完了にする（管理者へ通知）";
       compBtn.classList.remove("completed");
     }
     compBtn.onclick = () => toggleGroupDeliveryCompletion(group, !allDone);

     const container = document.getElementById("packageCardsContainer");
     container.innerHTML = "";
     group.items.forEach(pin => {
       const meta = parsePinExtra(pin.memo);
       const card = document.createElement("div");
       card.className = "pizza-room-card" + (meta.completed ? " done" : "");
       card.innerHTML = `
        <div style="font-size:16px; font-weight:900; color:#0f172a; margin-bottom:4px;">
          ${meta.completed ? "✅ " : ""}${escapeHtml(meta.room || "部屋・目印メモ")}
          ${meta.assignee ? `<span class="assignee-pill">👤 ${escapeHtml(meta.assignee)}</span>` : ""}
        </div>
        <div style="font-size:13px; color:#334155; font-weight:700;">${escapeHtml(meta.text || "メモなし")}</div>
      `;
       card.addEventListener("click", () => openPinEditModal(pin, group.lat, group.lng));
       container.appendChild(card);
     });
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
         clearTargetFlag();
         await sendRouteTransferToStaff(targetCode, targetLat, targetLng, destLabel);
         showLiveToast(`📡 ${STAFF_LIST[targetCode].name}さんへ「${destLabel}」を転送しました`, true);
       };
     } else {
       adminPinBox.style.display = "none";
     }
     document.getElementById("deliveryCardSheet").style.display = "block";
   }

   async function toggleGroupDeliveryCompletion(group, markCompleted) {
     closeSheets();
     for (const pin of group.items) {
       const meta = parsePinExtra(pin.memo);
       const plainMemo = meta.text || "";
       const extraObj = {
         ...meta,
         completed: markCompleted,
         completedBy: markCompleted ? currentUser : "",
         completedAt: markCompleted ? new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : ""
       };
       delete extraObj.text;

       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: pin.id,
           lat: String(pin.lat),
           lng: String(pin.lng),
           name: pin.name,
           memo: `${plainMemo}||JSON:${JSON.stringify(extraObj)}`,
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
     }
     await fetchPins();
   }

   function startMovePinMode(group) {
     closeSheets();
     clearTargetFlag();
     movingGroupTarget = group;

     const el = document.createElement("div");
     el.className = "target-flag-marker";
     el.textContent = "🚩";

     movePinFlagMarker = new maplibregl.Marker({ element: el, draggable: true })
       .setLngLat([group.lng, group.lat])
       .addTo(map);

     document.getElementById("pinMoveBanner").style.display = "flex";
     map.flyTo({ center: [group.lng, group.lat], zoom: Math.max(map.getZoom(), 18) });
   }

   function cancelMovePinMode() {
     movingGroupTarget = null;
     if (movePinFlagMarker) { movePinFlagMarker.remove(); movePinFlagMarker = null; }
     document.getElementById("pinMoveBanner").style.display = "none";
   }

   async function fetchFullReverseAddress(lat, lng) {
     let muni = "", town = "";
     try {
       const gsiRes = await fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lng}`);
       const gsiJson = await gsiRes.json();
       if (gsiJson && gsiJson.results && gsiJson.results.lv01Nm) {
         town = String(gsiJson.results.lv01Nm).trim();
       }
     } catch (e) {}

     try {
       const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=ja`);
       const nomJson = await nomRes.json();
       if (nomJson && nomJson.address) {
         const a = nomJson.address;
         const pref = a.province || a.state || "";
         const county = a.county || "";
         const city = a.city || a.town || a.village || a.suburb || "";
         const sub = a.quarter || a.neighbourhood || a.suburb || town || "";
         const house = a.house_number ? ` ${a.house_number}` : "";
         muni = `${pref}${county}${city}${sub}${house}`.trim();
       }
     } catch (e) {}

     return muni || town || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
   }

  　function setTargetFlag(lat, lng, presetAddr = "", forcePin = false) {
     if (!map) return;
     if (!forcePin && (isNavigating || document.body.classList.contains("nav-active") || isDrawMode || window._rmBlockMapPin)) return;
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
         clearTargetFlag();
         await sendRouteTransferToStaff(targetCode, targetLat, targetLng, destLabel);
         showLiveToast(`📡 ${STAFF_LIST[targetCode].name}さんへ「${destLabel}」を転送しました`, true);
       };
     } else {
       adminPinBox.style.display = "none";
     }
    
     document.getElementById("pinSheet").style.display = "block";
   }

   function extractCleanAddressFromInput(rawInput) {
     let text = (rawInput || "").trim();
     if (!text) return "";

     const urlMatch = text.match(/https?:\/\/[^\s]+/i);
     if (urlMatch) {
       try {
         const u = new URL(urlMatch[0]);
         const qParam = u.searchParams.get("q") || u.searchParams.get("query") || u.searchParams.get("destination") || u.searchParams.get("daddr");
         if (qParam) {
           text = decodeURIComponent(qParam.replace(/\+/g, " ")).trim();
         } else {
           const placeMatch = u.pathname.match(/\/place\/([^\/]+)/);
           if (placeMatch && placeMatch[1]) {
             text = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
           } else {
             const atMatch = urlMatch[0].match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
             if (atMatch) text = `${atMatch[1]},${atMatch[2]}`;
           }
         }
       } catch (e) {
         const qFallback = text.match(/[?&](?:q|query|destination)=([^&\s]+)/i);
         if (qFallback) {
           try { text = decodeURIComponent(qFallback[1].replace(/\+/g, " ")).trim(); } catch (err) {}
         }
       }
     }

     text = text.replace(/〒?\s*\d{3}[-ー－]\d{4}\s*/g, "").trim();
     return text;
   }

   function normalizeAddressQuery(str) {
     return (str || "")
       .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
       .replace(/[ー－―‐−–—]/g, "-")
       .replace(/\s+/g, " ")
       .trim();
   }

  function parseQrAddressCandidates(rawInput) {
     let text = extractCleanAddressFromInput(rawInput);
     if (!text) return { cleaned: "", apartment: "", fullLot: "", chomeOnly: "", keywords: [] };

     // 伝票番号・電話番号・様/殿・改行などの不要文字を除去
     let cleaned = text
       .replace(/[\r\n\t]+/g, " ")
       .replace(/(?:お問い?合わせ|伝票|管理|荷物)\s*(?:番号|No\.?|NO\.?)\s*[:：]?\s*[A-Za-z0-9\-]+/gi, " ")
       .replace(/0\d{1,4}[-ー－]\d{1,4}[-ー－]\d{3,4}/g, " ")
       .replace(/\b\d{10,14}\b/g, " ")
       .replace(/〒?\s*\d{3}[-ー－]\d{4}/g, " ")
       .replace(/\s+/g, " ")
       .trim();

     // 部屋番号（例: 203号室, 102号, #301）を除いた建物名・アパート名を抽出
     const withoutRoom = cleaned
       .replace(/[\s\-]?\d{1,4}\s*(?:号室|号棟|階|F)\b/gi, "")
       .replace(/\s+#?\d{2,4}$/, "")
       .trim();

     // アパート・マンション・建物名候補を抽出（カタカナ・漢字・英数字の建物名）
     let apartment = "";
     const bldgPattern = withoutRoom.match(
       /([ァ-ヶー一-龠々A-Za-z0-9・\-]{2,20}(?:ハイツ|コーポ|メゾン|ハイム|レジデンス|ヴィラ|シャトー|パレス|コート|ガーデン|テラス|プラザ|パーク|マンション|アパート|ビル|荘|館|寮|棟)[A-Za-z0-9\-ⅠⅡⅢⅣⅤ]*)/
     );
     if (bldgPattern) {
       apartment = bldgPattern[1].trim();
     } else {
       // 番地（数字-数字 や 番地/号）の後ろに続く建物名を抽出
       const afterLotMatch = withoutRoom.match(/(?:\d+[-ー－]\d+|\d+番地?|\d+号)\s+([^\s\d]{2,20}[A-Za-z0-9\-ⅠⅡⅢⅣⅤ]*)/);
       if (afterLotMatch && !/(?:様|殿|方|北海道|都|道|府|県)$/.test(afterLotMatch[1])) {
         apartment = afterLotMatch[1].trim();
       }
     }

     // 丁目・条・番地を含む住所部分を抽出
     const normFull = normalizeAddressQuery(withoutRoom);
     let fullLot = "";
     const lotMatch = normFull.match(
       /((?:北海道)?(?:[^\s\d]{1,10}[市町村区])?[^\s\d]{1,12}(?:\d+条)?(?:\d+丁目|\d+番地?|\d+-\d+)(?:-\d+)?)/
     );
     if (lotMatch) {
       fullLot = lotMatch[1].trim();
     }

     // 丁目・条までのエリア住所を抽出
     let chomeOnly = "";
     const chomeMatch = normFull.match(
       /((?:北海道)?(?:[^\s\d]{1,10}[市町村区])?[^\s\d]{1,12}(?:\d+条)?\d+丁目)/
     );
     if (chomeMatch) {
       chomeOnly = chomeMatch[1].trim();
     } else if (fullLot) {
       chomeOnly = fullLot.replace(/-\d+(?:-\d+)?$/, "").replace(/\d+番地?$/, "").trim();
     }

     const keywords = Array.from(new Set(
       [apartment, fullLot, chomeOnly]
         .map(s => normalizeText(s))
         .filter(s => s && s.length >= 2)
     ));

     return { cleaned: withoutRoom, apartment, fullLot, chomeOnly, keywords };
   }

   async function executeSearch(queryText, isFromQr = false) {
     const inputEl = document.getElementById("searchInput");
     const rawInput = (queryText !== undefined ? queryText : inputEl.value).trim();
     if (!rawInput) return;
     inputEl.blur();

     const parsedQr = parseQrAddressCandidates(rawInput);
     const extracted = parsedQr.cleaned || extractCleanAddressFromInput(rawInput);
     if (!extracted) return;

     // QR読み取り時は抽出した住所・アパート名を検索欄に分かりやすくセット
     const displayQuery = isFromQr
       ? ([parsedQr.fullLot, parsedQr.apartment].filter(Boolean).join(" ") || extracted)
       : extracted;
     inputEl.value = displayQuery;

     const coordMatch = extracted.match(/^(-?\d+\.\d+)\s*[,、\s]\s*(-?\d+\.\d+)$/);
     if (coordMatch) {
       const lat = parseFloat(coordMatch[1]);
       const lng = parseFloat(coordMatch[2]);
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, extracted);
       return;
     }

     const tokens = normalizeText(displayQuery).split(/\s+/).filter(Boolean);
     const qrKeys = parsedQr.keywords;

          const normQuery = normalizeText(displayQuery);
     const hasLotToken = /\d+(?:-\d+|番地?|号)/.test(normalizeAddressQuery(displayQuery));

     const scorePinOrDict = (hayRaw, metaAddr = "") => {
       const hay = normalizeText(hayRaw);
       const addrNorm = normalizeText(metaAddr);
       if (!hay) return 0;
       if (normQuery && (addrNorm === normQuery || hay.includes(normQuery))) return 100;
       if (tokens.length > 0 && tokens.every(t => hay.includes(t))) {
         return hasLotToken ? 80 : 60;
       }
       if (!hasLotToken && qrKeys.length > 0 && qrKeys.some(k => hay.includes(k))) return 40;
       return 0;
     };

     const pickBestMatches = (list, getText, getAddr = () => "") => {
       const scored = list
         .map(item => ({ item, score: scorePinOrDict(getText(item), getAddr(item)) }))
         .filter(x => x.score >= (hasLotToken ? 80 : 40));
       if (!scored.length) return [];
       const maxScore = Math.max(...scored.map(x => x.score));
       return scored.filter(x => x.score === maxScore).map(x => x.item);
     };

     // 1) 登録済み配達ピンから検索（完全一致・番地一致優先）
     const memoMatches = pickBestMatches(
       savedPins,
       p => {
         const m = parsePinExtra(p.memo);
         return `${p.name || ""} ${m.address || ""} ${m.room || ""} ${m.text || ""}`;
       },
       p => parsePinExtra(p.memo).address || ""
     );
     if (memoMatches.length === 1) {
       const hit = memoMatches[0];
       const lat = parseFloat(hit.lat);
       const lng = parseFloat(hit.lng);
       const meta = parsePinExtra(hit.memo);
       const fullAddr = meta.address || hit.name || displayQuery;
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, fullAddr);
       return;
     } else if (memoMatches.length > 1) {
       showPinList(memoMatches, `登録メモ検索結果（${memoMatches.length}件）`);
       return;
     }

     // 2) 登録済み建物図形の住所・アパート名から検索
     const buildingMatches = mapAnnotations.filter(a => a.type === "building" && a.address && matchesPinOrDict(a.address));
     if (buildingMatches.length === 1) {
       const hit = buildingMatches[0];
       closeSheets();
       followUser = false;
       map.flyTo({ center: [hit.centerLng, hit.centerLat], zoom: 18 });
       setTargetFlag(hit.centerLat, hit.centerLng, hit.address);
       return;
     } else if (buildingMatches.length > 1) {
       const asPseudoPins = buildingMatches.map((b, idx) => ({
         id: `bldg_${idx}`,
         lat: String(b.centerLat),
         lng: String(b.centerLng),
         name: `🏢 ${b.address}`,
         memo: `登録建物||JSON:${JSON.stringify({ address: b.address, isSearchDict: true })}`
       }));
       showPinList(asPseudoPins, `建物住所の検索結果（${buildingMatches.length}件）`);
       return;
     }

     // 3) 地図上の付箋から検索
     const stickyMatches = mapAnnotations.filter(a => a.type === "sticky" && a.text && matchesPinOrDict(a.text));
     if (stickyMatches.length === 1) {
       const hit = stickyMatches[0];
       closeSheets();
       followUser = false;
       map.flyTo({ center: [hit.lng, hit.lat], zoom: 18 });
       setTargetFlag(hit.lat, hit.lng, displayQuery);
       return;
     } else if (stickyMatches.length > 1) {
       const asPseudoPins = stickyMatches.map((st, idx) => ({
         id: `sticky_${idx}`,
         lat: String(st.lat),
         lng: String(st.lng),
         name: `📝 ${st.text}`,
         memo: `付箋ラベル||JSON:${JSON.stringify({ address: "地図上の付箋", isSearchDict: true })}`
       }));
       showPinList(asPseudoPins, `付箋の検索結果（${stickyMatches.length}件）`);
       return;
     }

     // 4) 基本住所辞書から検索
     const dictMatches = searchDictPins.filter(p => matchesPinOrDict(`${p.name} ${p.memo}`));
     if (dictMatches.length === 1) {
       const hit = dictMatches[0];
       const lat = parseFloat(hit.lat);
       const lng = parseFloat(hit.lng);
       const meta = parsePinExtra(hit.memo);
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, meta.address || displayQuery);
       return;
     } else if (dictMatches.length > 1) {
       showPinList(dictMatches, `基本住所の検索候補（${dictMatches.length}件）`);
       return;
     }

     // 5) 番地 → 丁目 → アパート名の順で国土地理院API＆OSM検索
     const cleanQ = normalizeAddressQuery(parsedQr.fullLot || displayQuery);
     const noSuffixLetterQ = cleanQ.replace(/(\d+)[A-Za-zＡ-Ｚａ-ｚ]+$/g, "$1").trim();
     const mainLotOnlyQ = noSuffixLetterQ.replace(/-\d+$/, "").trim();
     const chomeQ = parsedQr.chomeOnly ? normalizeAddressQuery(parsedQr.chomeOnly) : "";
     const aptQ = parsedQr.apartment || "";
     const searchQueries = Array.from(new Set([cleanQ, noSuffixLetterQ, mainLotOnlyQ, chomeQ, aptQ].filter(Boolean)));

     for (const sq of searchQueries) {
       // 国土地理院 住所検索API（日本の丁目・番地に強い）
       try {
         const gsiRes = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(sq)}`);
         if (gsiRes.ok) {
           const gsiList = await gsiRes.json();
           if (Array.isArray(gsiList) && gsiList.length >= 1 && gsiList[0].geometry) {
             const [lng, lat] = gsiList[0].geometry.coordinates;
             closeSheets();
             followUser = false;
             map.flyTo({ center: [lng, lat], zoom: 18 });
             setTargetFlag(lat, lng, displayQuery);
             return;
           }
         }
       } catch (e) {}

       // OpenStreetMap Nominatim フォールバック
       try {
         const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=jp&limit=6&q=${encodeURIComponent(sq)}`;
         const nomRes = await fetch(nomUrl);
         if (nomRes.ok) {
           const nomList = await nomRes.json();
           if (nomList && nomList.length >= 1) {
             const lat = parseFloat(nomList[0].lat);
             const lng = parseFloat(nomList[0].lon);
             closeSheets();
             followUser = false;
             map.flyTo({ center: [lng, lat], zoom: 18 });
             setTargetFlag(lat, lng, displayQuery);
             return;
           }
         }
       } catch (e) {}
     }

     alert(`「${displayQuery}」が見つかりませんでした。\n地図上で直接場所をタップして赤い旗（🚩）を立てられます。`);
   }

   function showPinList(list, title) {
     closeSheets();
     document.getElementById("listSheetTitle").textContent = title;
     const container = document.getElementById("pinListContainer");
     container.innerHTML = "";
     if (!list.length) {
       container.innerHTML = `<div style="padding:16px; color:#64748b; text-align:center;">登録された配達先はまだありません</div>`;
     }
     list.forEach((p, idx) => {
       const meta = parsePinExtra(p.memo);
       const assigneeBadge = meta.assignee
        ? `<span class="assignee-pill">👤 ${escapeHtml(meta.assignee)}</span>`
        : (!meta.isSearchDict ? `<span class="assignee-pill">👤 全員</span>` : "");

      const div = document.createElement("div");
      div.style.cssText = "padding:12px; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;";
      div.innerHTML = `
        <div style="flex:1; cursor:pointer;">
          <div style="font-weight:900; font-size:15px;">${meta.completed ? "✅ " : `${idx + 1}. `}${escapeHtml(p.name)} ${meta.room ? `(${escapeHtml(meta.room)})` : ""}${assigneeBadge}</div>
          <div style="font-size:12px; color:#64748b;">${escapeHtml(meta.address || "")} ${meta.isSearchDict ? "【検索候補】" : escapeHtml(meta.text || "")}</div>
        </div>
        <button class="outline-teal-btn" style="padding:6px 12px;">▲ ナビ</button>
      `;
       div.querySelector("div").onclick = () => {
         const lat = parseFloat(p.lat), lng = parseFloat(p.lng);
         followUser = false;
         map.flyTo({ center: [lng, lat], zoom: 17 });
         if (meta.isSearchDict) {
           closeSheets();
           setTargetFlag(lat, lng, meta.address || p.name);
         } else {
           openDeliveryCardSheet({ lat, lng, num: idx + 1, items: [p] });
         }
       };
       div.querySelector("button").onclick = () => openRoutePreview(parseFloat(p.lat), parseFloat(p.lng), p.name || "目的地");
       container.appendChild(div);
     });
     document.getElementById("listSheet").style.display = "block";
   }

   function scanQrTick() {
     const video = document.getElementById("qrVideo");
     const canvas = document.getElementById("qrCanvas");
     if (!qrStream) return;
     if (video.readyState === video.HAVE_ENOUGH_DATA) {
       canvas.width = video.videoWidth;
       canvas.height = video.videoHeight;
       const ctx = canvas.getContext("2d");
       ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
       const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
       const code = jsQR(img.data, img.width, img.height);
       if (code && code.data) {
         stopQrScan();
         handleQrData(code.data);
         return;
       }
     }
     requestAnimationFrame(scanQrTick);
   }

   function stopQrScan() {
     if (qrStream) {
       qrStream.getTracks().forEach(t => t.stop());
       qrStream = null;
     }
     document.getElementById("qrSheet").style.display = "none";
   }

    function handleQrData(text) {
     executeSearch(text, true);
   }
