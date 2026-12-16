const STORAGE_KEY = "skyblock-prices-settings";

const DEFAULTS = {
  bazaarItems: [
    { itemId: "COMPOST", coins: null },
    { itemId: "ENCHANTED_BREAD", coins: null },
    { itemId: "HOT_POTATO_BOOK", coins: null },
  ],
  auctionItems: [
    { itemId: "Chestplate_of_Divan", coins: null },
    { itemId: "Warden_Helmet", coins: null },
    { itemId: "Hyperion", coins: null },
  ],
  updateInterval: 30,
  use24HourFormat: true,
  buyOrSellInDiff: true,
  itemOrder: "added",
};

const ITEM_ORDERS = ["added", "alphabetical", "mostProfitable", "leastProfitable"];

function itemsOrderOrDefault(value) {
  return ITEM_ORDERS.includes(value) ? value : "added";
}

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULTS));
}

const BAZAAR_URL = "https://api.hypixel.net/skyblock/bazaar";
const AUCTION_URL = "https://sky.coflnet.com/api/auctions/tag/";

let settings = cloneDefaults();
let updateTimer = null;
let updateSeq = 0;

const $ = (id) => document.getElementById(id);

function formatNumber(value) {
  return Math.round(value).toLocaleString("en-US");
}

function parseItemLine(itemLine) {
  const parts = itemLine.trim().split(/\s+/);
  const itemId = parts[0] || "";
  let coins = null;

  if (parts.length >= 2) {
    const possibleCoins = parseFloat(parts[1]);
    if (!isNaN(possibleCoins) && possibleCoins > 0) {
      coins = possibleCoins;
    }
  }

  return { itemId, coins };
}

function parseItemsList(text, fallbackId) {
  const items = (text || "")
    .split("\n")
    .map(parseItemLine)
    .filter((item) => item.itemId !== "");

  if (items.length === 0) {
    return fallbackId ? [{ itemId: fallbackId, coins: null }] : [];
  }
  return items;
}

function normalizeItem(item) {
  const itemId = String((item && item.itemId) || "").trim();
  const coins = Number(item && item.coins);
  return { itemId, coins: Number.isFinite(coins) && coins > 0 ? coins : null };
}

function normalizeItems(items, fallbackId) {
  const list = Array.isArray(items)
    ? items.map(normalizeItem).filter((item) => item.itemId !== "")
    : [];
  if (list.length === 0) {
    return fallbackId ? [{ itemId: fallbackId, coins: null }] : [];
  }
  return list;
}

function getColorFromPercentage(percentage) {
  const clampedPerc = Math.max(-100, Math.min(100, percentage));

  let r, g, b;

  if (clampedPerc <= -10) {
    const t = (clampedPerc + 100) / 90;
    r = Math.round(139 + (255 - 139) * t);
    g = 0;
    b = 0;
  } else if (clampedPerc <= 0) {
    const t = (clampedPerc + 10) / 10;
    r = 255;
    g = Math.round(255 * t);
    b = 0;
  } else if (clampedPerc <= 10) {
    const t = clampedPerc / 10;
    r = Math.round(255 * (1 - t));
    g = 255;
    b = 0;
  } else {
    const t = (clampedPerc - 10) / 90;
    r = 0;
    g = Math.round(255 - (255 - 100) * t);
    b = 0;
  }

  const alpha = 0.3 + (0.7 * Math.abs(clampedPerc)) / 100;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getProfitPercentage(apiPrice, expectedCoins) {
  if (typeof apiPrice !== "number" || !isFinite(apiPrice) || apiPrice <= 0) return null;
  if (typeof expectedCoins !== "number" || !isFinite(expectedCoins) || expectedCoins <= 0) return null;
  return ((apiPrice - expectedCoins) / expectedCoins) * 100;
}

function sortSection(section, entries, order) {
  if (order === "added") return;
  const sorted = entries.slice();
  sorted.sort((a, b) => {
    if (order === "alphabetical") {
      return a.item.itemId.localeCompare(b.item.itemId, undefined, { sensitivity: "base" });
    }
    const ap = a.profit;
    const bp = b.profit;
    if (ap == null && bp == null) return 0;
    if (ap == null) return 1;
    if (bp == null) return -1;
    return order === "mostProfitable" ? bp - ap : ap - bp;
  });
  const emptyNote = section.querySelector(".empty-note");
  sorted.forEach((entry) => section.appendChild(entry.card.box));
  if (emptyNote) section.appendChild(emptyNote);
}

function applyBorder(box, apiPrice, expectedCoins) {
  if (typeof apiPrice !== "number" || isNaN(apiPrice) || apiPrice <= 0) return;
  if (typeof expectedCoins !== "number" || expectedCoins <= 0) return;

  const percentage = ((apiPrice - expectedCoins) / expectedCoins) * 100;
  const color = getColorFromPercentage(percentage);
  box.style.border = `2px solid ${color}`;
  box.style.borderRadius = "10px";
  box.style.padding = "5px";
}

function makeCard(name) {
  const box = document.createElement("div");
  box.className = "item-box";

  const nameEl = document.createElement("div");
  nameEl.className = "item-name";
  nameEl.textContent = name;

  const priceEl = document.createElement("div");
  priceEl.className = "item-price";
  priceEl.textContent = "Loading…";

  box.appendChild(nameEl);
  box.appendChild(priceEl);
  return { box, priceEl };
}

function setCardPrice(card, text, isError) {
  card.priceEl.textContent = text;
  card.priceEl.classList.toggle("error", !!isError);
}

function makeSection(title) {
  const container = document.createElement("section");
  container.className = "section-container";

  const header = document.createElement("h2");
  header.className = "section-header";
  header.textContent = title;

  const sep = document.createElement("div");
  sep.className = "header-separator";

  container.appendChild(header);
  container.appendChild(sep);
  return container;
}

function makeEmptyNote(text) {
  const note = document.createElement("div");
  note.className = "empty-note";
  note.textContent = text;
  return note;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson(url) {
  const res = await Neutralino.net.get(url);
  if (!res || res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res ? res.status : "error"}`);
  }
  return JSON.parse(res.body);
}

function updateTimestamp() {
  const fmt = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: !settings.use24HourFormat,
  });
  $("last-updated").textContent = `Last Updated: ${fmt}`;
}

async function fillAuctionCard(card, item) {
  try {
    const data = await requestJson(AUCTION_URL + encodeURIComponent(item.itemId.trim()) + "/active/bin");
    if (!Array.isArray(data) || data.length === 0) {
      setCardPrice(card, "No BIN listings found", true);
      return null;
    }

    const price = Number(data[0].startingBid);
    if (isNaN(price)) {
      setCardPrice(card, "Invalid response", true);
      return null;
    }

    setCardPrice(card, `Lowest BIN: ${formatNumber(price)} coins`, false);
    applyBorder(card.box, price, item.coins);
    return price;
  } catch (e) {
    setCardPrice(card, "Request failed", true);
    return null;
  }
}

async function update() {
  const seq = ++updateSeq;
  const content = $("content");
  content.innerHTML = "";

  updateTimestamp();

  const bazaarItems = normalizeItems(settings.bazaarItems, "COMPOST");
  const auctionItems = normalizeItems(settings.auctionItems, "Chestplate_of_Divan");

  // Bazaar section
  const bazaarSection = makeSection("Bazaar Items");
  const bazaarCards = bazaarItems.map((item) => {
    const card = makeCard(item.itemId);
    bazaarSection.appendChild(card.box);
    return { card, item, profit: null };
  });
  content.appendChild(bazaarSection);

  // Auction House section
  const auctionSection = makeSection("Auction House Items");
  const auctionCards = auctionItems.map((item) => {
    const card = makeCard(item.itemId);
    auctionSection.appendChild(card.box);
    return { card, item, profit: null };
  });
  content.appendChild(auctionSection);

  if (bazaarCards.length === 0) bazaarSection.appendChild(makeEmptyNote("No bazaar items."));
  if (auctionCards.length === 0) auctionSection.appendChild(makeEmptyNote("No auction items."));

  const bazaarPromise = (async () => {
    let data = null;
    try {
      data = await requestJson(BAZAAR_URL);
    } catch (e) {
      data = null;
    }

    for (const entry of bazaarCards) {
      const { card, item } = entry;
      if (seq !== updateSeq) return;
      if (!data || !data.products) {
        setCardPrice(card, "Request failed", true);
        continue;
      }
      const product = data.products[item.itemId.trim()];
      const sellEntry = product && product.sell_summary && product.sell_summary[0];
      const buyEntry = product && product.buy_summary && product.buy_summary[0];

      if (!sellEntry || !buyEntry) {
        setCardPrice(card, "Invalid item", true);
        continue;
      }

      const sellPrice = Number(sellEntry.pricePerUnit);
      const buyPrice = Number(buyEntry.pricePerUnit);

      if (isNaN(sellPrice) || isNaN(buyPrice)) {
        setCardPrice(card, "Invalid item", true);
        continue;
      }

      setCardPrice(
        card,
        `Buy ${formatNumber(sellPrice)} - ${formatNumber(buyPrice)} Sell`,
        false
      );
      const usedPrice = settings.buyOrSellInDiff ? buyPrice : sellPrice;
      applyBorder(card.box, usedPrice, item.coins);
      entry.profit = getProfitPercentage(usedPrice, item.coins);
    }
    if (seq !== updateSeq) return;
    sortSection(bazaarSection, bazaarCards, settings.itemOrder);
  })();

  const auctionPromise = (async () => {
    for (let i = 0; i < auctionCards.length; i++) {
      if (seq !== updateSeq) return;
      if (i > 0) await sleep(500);
      if (seq !== updateSeq) return;
      const price = await fillAuctionCard(auctionCards[i].card, auctionCards[i].item);
      auctionCards[i].profit = getProfitPercentage(price, auctionCards[i].item.coins);
    }
    if (seq !== updateSeq) return;
    sortSection(auctionSection, auctionCards, settings.itemOrder);
  })();

  await Promise.all([bazaarPromise, auctionPromise]);
}

function setupTimer() {
  if (updateTimer) clearInterval(updateTimer);
  const minutes = Math.max(5, Math.min(120, Number(settings.updateInterval) || 30));
  updateTimer = setInterval(update, minutes * 60 * 1000);
}

async function loadSettings() {
  settings = cloneDefaults();
  try {
    const raw = await Neutralino.storage.getData(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      settings = { ...settings, ...saved };
      if (!Array.isArray(saved.bazaarItems) && typeof saved.bazaarItemsList === "string") {
        settings.bazaarItems = parseItemsList(saved.bazaarItemsList, "");
      }
      if (!Array.isArray(saved.auctionItems) && typeof saved.auctionItemsList === "string") {
        settings.auctionItems = parseItemsList(saved.auctionItemsList, "");
      }
      settings.bazaarItems = normalizeItems(settings.bazaarItems, "");
      settings.auctionItems = normalizeItems(settings.auctionItems, "");
    }
  } catch (e) {
    settings = cloneDefaults();
  }
  settings.updateInterval = Math.max(5, Math.min(120, Number(settings.updateInterval) || 30));
  if (!ITEM_ORDERS.includes(settings.itemOrder)) settings.itemOrder = "added";
}

async function saveSettings() {
  try {
    await Neutralino.storage.setData(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    console.error("Failed to save settings:", e);
  }
}

function makeItemRow(item) {
  const row = document.createElement("div");
  row.className = "item-row";

  const nameField = document.createElement("label");
  nameField.className = "item-field item-field-name";
  const nameLabel = document.createElement("span");
  nameLabel.textContent = "Item ID";
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "item-id";
  nameInput.placeholder = "e.g. COMPOST";
  nameInput.spellcheck = false;
  nameInput.value = item && item.itemId ? item.itemId : "";
  nameField.appendChild(nameLabel);
  nameField.appendChild(nameInput);

  const priceField = document.createElement("label");
  priceField.className = "item-field item-field-price";
  const priceLabel = document.createElement("span");
  priceLabel.textContent = "Price";
  const priceInput = document.createElement("input");
  priceInput.type = "text";
  priceInput.inputMode = "decimal";
  priceInput.className = "item-price";
  priceInput.placeholder = "Optional";
  priceInput.value = item && item.coins ? String(item.coins) : "";
  priceField.appendChild(priceLabel);
  priceField.appendChild(priceInput);

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "remove-btn";
  removeBtn.title = "Remove item";
  removeBtn.innerHTML = "&times;";
  removeBtn.addEventListener("click", () => row.remove());

  row.appendChild(nameField);
  row.appendChild(priceField);
  row.appendChild(removeBtn);
  return row;
}

function fillItemList(container, items) {
  container.innerHTML = "";
  const list = items && items.length ? items : [{ itemId: "", coins: null }];
  list.forEach((item) => container.appendChild(makeItemRow(item)));
}

function readItemList(container) {
  const items = [];
  container.querySelectorAll(".item-row").forEach((row) => {
    const itemId = row.querySelector(".item-id").value.trim();
    if (!itemId) return;
    const priceText = row.querySelector(".item-price").value.replace(/,/g, "").trim();
    const price = parseFloat(priceText);
    items.push({ itemId, coins: Number.isFinite(price) && price > 0 ? price : null });
  });
  return items;
}

function fillSettingsForm() {
  $("set-interval").value = settings.updateInterval;
  $("set-24h").checked = !!settings.use24HourFormat;
  $("set-sell-diff").checked = !!settings.buyOrSellInDiff;
  $("set-item-order").value = itemsOrderOrDefault(settings.itemOrder);
  fillItemList($("bazaar-list"), settings.bazaarItems);
  fillItemList($("auction-list"), settings.auctionItems);
}

function addItemRow(listId) {
  const list = $(listId);
  const row = makeItemRow({ itemId: "", coins: null });
  list.appendChild(row);
  row.querySelector(".item-id").focus();
}

function openSettings() {
  fillSettingsForm();
  $("settings-panel").classList.remove("hidden");
  $("content").classList.add("hidden");
}

function closeSettings() {
  $("settings-panel").classList.add("hidden");
  $("content").classList.remove("hidden");
}

async function applySettings() {
  const interval = Number($("set-interval").value);
  settings.updateInterval = isNaN(interval) ? 30 : Math.max(5, Math.min(120, interval));
  settings.use24HourFormat = $("set-24h").checked;
  settings.buyOrSellInDiff = $("set-sell-diff").checked;
  settings.itemOrder = itemsOrderOrDefault($("set-item-order").value);
  settings.bazaarItems = readItemList($("bazaar-list"));
  settings.auctionItems = readItemList($("auction-list"));

  await saveSettings();
  closeSettings();
  setupTimer();
  update();
}

async function resetSettings() {
  settings = cloneDefaults();
  await saveSettings();
  fillSettingsForm();
  closeSettings();
  setupTimer();
  update();
}

Neutralino.init();

Neutralino.events.on("windowClose", () => {
  Neutralino.app.exit();
});

$("refresh-btn").addEventListener("click", () => {
  update();
});

$("settings-btn").addEventListener("click", () => {
  const panel = $("settings-panel");
  if (panel.classList.contains("hidden")) openSettings();
  else closeSettings();
});

$("apply-btn").addEventListener("click", applySettings);
$("reset-btn").addEventListener("click", resetSettings);
$("close-settings-btn").addEventListener("click", closeSettings);
$("add-bazaar-btn").addEventListener("click", () => addItemRow("bazaar-list"));
$("add-auction-btn").addEventListener("click", () => addItemRow("auction-list"));

(async function start() {
  await loadSettings();
  setupTimer();
  update();
})();
