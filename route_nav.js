// === 元の行番号: 3964 〜 4472 行目 ===
         clearTargetFlag();
         await sendRouteTransferToStaff(targetCode, targetLat, targetLng, destLabel);
         showLiveToast(`📡 ${STAFF_LIST[targetCode].name}さんへ「${destLabel}」を転送しました`, true);
       };
     } else {
       adminPinBox.style.display = "none";
     }
    
     document.getElementById("pinSheet").style.display = "block";
   }

   document.getElementById("savePinBtn").addEventListener("click", async () => {
     let id = document.getElementById("editPinId").value;
     const lat = document.getElementById("editPinLat").value;
     const lng = document.getElementById("editPinLng").value;
     const name = document.getElementById("pinNameInput").value.trim() || "名称未設定";
     const roomVal = document.getElementById("pinRoomInput").value.trim();
     const plainMemo = document.getElementById("pinMemoInput").value.trim();

     if (!id) {
       const normName = name.replace(/\s+/g, "").trim();
       const normRoom = roomVal.replace(/\s+/g, "").trim();
       const dup = savedPins.find(p => {
         const m = parsePinExtra(p.memo);
         return !m.completed &&
           String(p.name || "").replace(/\s+/g, "").trim() === normName &&
           String(m.room || "").replace(/\s+/g, "").trim() === normRoom;
       });
       id = dup ? dup.id : String(Date.now());
     }
    
     const extraObj = {
       address: document.getElementById("pinAddressInput").value.trim(),
       room: document.getElementById("pinRoomInput").value.trim(),
       facility: document.getElementById("pinFacilityInput").value.trim(),
       assignee: document.getElementById("pinAssigneeSelect").value
     };

     closeSheets();
     clearTargetFlag();
     await fetch(GAS_URL, {
       method: "POST",
       body: JSON.stringify({
         action: "save", id, lat, lng, name,
         memo: `${plainMemo}||JSON:${JSON.stringify(extraObj)}`,
         staff: currentUser,
         updated: new Date().toLocaleString("ja-JP")
       })
     });
     await fetchPins();
   });

   document.getElementById("saveSearchDictBtn").addEventListener("click", async () => {
     if (!isAdminMode) return;
     const id = document.getElementById("editPinId").value || `dict_${Date.now()}`;
     const lat = document.getElementById("editPinLat").value;
     const lng = document.getElementById("editPinLng").value;
     const addr = document.getElementById("pinAddressInput").value.trim();
     const name = document.getElementById("pinNameInput").value.trim() || addr || "登録住所";
     const plainMemo = document.getElementById("pinMemoInput").value.trim();

     const extraObj = {
       address: addr,
       room: document.getElementById("pinRoomInput").value.trim(),
       facility: document.getElementById("pinFacilityInput").value.trim(),
       isSearchDict: true
     };

     closeSheets();
     clearTargetFlag();
     await fetch(GAS_URL, {
       method: "POST",
       body: JSON.stringify({
         action: "save", id, lat, lng, name,
         memo: `${plainMemo}||JSON:${JSON.stringify(extraObj)}`,
         staff: currentUser,
         updated: new Date().toLocaleString("ja-JP")
       })
     });
     await fetchPins();
     alert(`「${name}」を検索用辞書（ピンなし）に登録しました。`);
   });

   document.getElementById("bulkImportDictBtn").addEventListener("click", async () => {
     if (!isAdminMode) return;
     const raw = prompt(
       "1行につき「住所または建物名, 緯度, 経度」の形式で貼り付けてください：\n" +
       "例：\n倶知安町高砂51-1, 42.90123, 140.75123\n倶知安町南1条東2丁目, 42.90345, 140.75456"
     );
     if (!raw || !raw.trim()) return;

     const lines = raw.trim().split(/\r?\n/);
     let successCount = 0;
     for (const line of lines) {
       const parts = line.split(/[,、\t]/).map(s => s.trim());
       if (parts.length < 3) continue;
       const label = parts[0];
       const lat = parseFloat(parts[1]);
       const lng = parseFloat(parts[2]);
       if (!label || isNaN(lat) || isNaN(lng)) continue;

       const extraObj = { address: label, isSearchDict: true };
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `dict_${Date.now()}_${successCount}`,
           lat: String(lat),
           lng: String(lng),
           name: label,
           memo: `検索辞書||JSON:${JSON.stringify(extraObj)}`,
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
       successCount++;
     }
     await fetchPins();
     alert(`${successCount}件の基本住所を検索辞書（ピンなし）に登録しました。`);
   });

   document.getElementById("deletePinBtn").addEventListener("click", async () => {
     const id = document.getElementById("editPinId").value;
     if (!id || !confirm("この登録を削除しますか？")) return;
     closeSheets();
     clearTargetFlag();
     await fetch(GAS_URL, { method: "POST", body: JSON.stringify({ action: "delete", id }) });
     await fetchPins();
   });

   document.getElementById("startNavFromPinBtn").addEventListener("click", () => {
     const lat = parseFloat(document.getElementById("editPinLat").value);
     const lng = parseFloat(document.getElementById("editPinLng").value);
     const name = document.getElementById("pinNameInput").value.trim() || document.getElementById("pinAddressInput").value.trim() || "目的地";
     openRoutePreview(lat, lng, name);
   });

   // ==========================================
   // 13. 検索（GoogleマップURL自動抽出 ＋ 住所のみ整形 ＋ 番地記号補完 ＋ 旗立て）・一覧・QR
   // ==========================================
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

   function normalizeText(str) {
     return (str || "").toLowerCase()
       .replace(/[Ａ-Ｚａ-ｚ０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
       .replace(/[ー－―‐−–—]/g, "-")
       .replace(/[\u30a1-\u30f6]/g, s => String.fromCharCode(s.charCodeAt(0) - 0x60));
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

     const matchesPinOrDict = (hayRaw) => {
       const hay = normalizeText(hayRaw);
       if (tokens.length > 0 && tokens.every(t => hay.includes(t))) return true;
       if (qrKeys.length > 0 && qrKeys.some(k => hay.includes(k))) return true;
       return false;
     };

     // 1) 登録済み配達ピンから検索（アパート名・番地・丁目）
     const memoMatches = savedPins.filter(p => matchesPinOrDict(`${p.name} ${p.memo}`));
     if (memoMatches.length === 1) {
       const hit = memoMatches[0];
       const lat = parseFloat(hit.lat);
       const lng = parseFloat(hit.lng);
       const meta = parsePinExtra(hit.memo);
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, meta.address || displayQuery);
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

   document.getElementById("addressJumpBtn").addEventListener("click", () => {
     const currentVal = document.getElementById("searchInput").value.trim();
     if (currentVal) executeSearch(currentVal);
     else {
       const addr = prompt("検索したい住所・施設名・座標を入力してください：");
       if (addr) { document.getElementById("searchInput").value = addr; executeSearch(addr); }
     }
   });

   document.getElementById("openListBtn").addEventListener("click", () => showPinList(savedPins, `配達リスト（${savedPins.length}件）`));
   document.getElementById("mySpotsBtn").addEventListener("click", () => showPinList(savedPins, `My配達地点（${savedPins.length}件）`));
   document.getElementById("menuBtn").addEventListener("click", () => showPinList(savedPins, `管理メニュー・配達一覧（${savedPins.length}件）`));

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

   // QRコード
   let qrStream = null;
   document.getElementById("qrBtn").addEventListener("click", async () => {
     closeSheets();
     document.getElementById("qrSheet").style.display = "block";
     const video = document.getElementById("qrVideo");
     try {
       qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
       video.srcObject = qrStream;
       video.play();
       requestAnimationFrame(scanQrTick);
     } catch (e) {
       alert("カメラを起動できませんでした。ブラウザのカメラ許可を確認してください。");
       stopQrScan();
     }
   });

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