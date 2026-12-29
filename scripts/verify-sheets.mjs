// Open every sheet at three phone viewports and assert buttons stay on screen.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const BASE = "http://127.0.0.1:4173";
const VIEWPORTS = [
  { width: 430, height: 932 },
  { width: 932, height: 430 },
  { width: 667, height: 375 },
];

let passed = 0;
function check(ok, label) {
  if (!ok) {
    console.error("sheet check failed:", label);
    process.exitCode = 1;
    throw new Error(label);
  }
  passed += 1;
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(BASE + "/");
      if (res.ok) return;
    } catch (_) {}
    await delay(250);
  }
  throw new Error("dev server is not running on 4173");
}

function launchChrome() {
  const port = 9401;
  const child = spawn("google-chrome", [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--user-data-dir=/tmp/chrome-jy-sheets",
    "--remote-debugging-port=" + port,
    "about:blank",
  ], { stdio: "ignore" });
  return { child, port };
}

async function pageWs(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const pages = await fetch("http://127.0.0.1:" + port + "/json/list").then((res) => res.json());
      const page = pages.find((entry) => entry.type === "page" && entry.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch (_) {}
    await delay(150);
  }
  throw new Error("chrome page did not open");
}

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  function send(method, params = {}) {
    const msgId = ++id;
    ws.send(JSON.stringify({ id: msgId, method, params }));
    return new Promise((resolve, reject) => {
      pending.set(msgId, { resolve, reject });
      setTimeout(() => {
        if (pending.has(msgId)) {
          pending.delete(msgId);
          reject(new Error("timeout " + method));
        }
      }, 20000);
    });
  }
  return { ws, ready, send };
}

await waitForServer();
const chrome = launchChrome();
try {
  const client = connect(await pageWs(chrome.port));
  await client.ready;
  await client.send("Page.enable");
  await client.send("Runtime.enable");

  async function evalExpr(expression) {
    const result = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || "evaluate failed");
    return result.result.value;
  }
  async function waitFor(expression, ms = 10000) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (await evalExpr(expression)) return;
      await delay(120);
    }
    throw new Error("timeout " + expression);
  }
  async function setViewport(view) {
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: view.width,
      height: view.height,
      deviceScaleFactor: 1,
      mobile: true,
    });
  }
  async function open(url) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await client.send("Page.navigate", { url });
      try {
        await waitFor(`document.readyState === "complete"`);
        await waitFor(`!!document.querySelector(".start-game, .game-stage")`);
        return;
      } catch (error) {
        if (attempt === 2) throw error;
      }
    }
  }
  async function assertType(name, view) {
    const report = await evalExpr(`(() => {
      const small = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = (node.textContent || "").trim();
        if (!text) continue;
        const el = node.parentElement;
        if (!el) continue;
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
        const box = el.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) continue;
        const size = parseFloat(style.fontSize);
        if (size < 14) small.push({ text: text.slice(0, 24), size, tag: el.className || el.tagName });
      }
      const buttons = [...document.querySelectorAll("button")].filter((btn) => {
        const box = btn.getBoundingClientRect();
        const style = getComputedStyle(btn);
        return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      });
      const short = buttons.filter((btn) => {
        const box = btn.getBoundingClientRect();
        return box.width < 47.5 || box.height < 47.5;
      }).map((btn) => ({ text: (btn.textContent || btn.getAttribute("aria-label") || "").trim().slice(0, 20), w: Math.round(btn.getBoundingClientRect().width), h: Math.round(btn.getBoundingClientRect().height) }));
      return { ok: small.length === 0 && short.length === 0, small, short };
    })()`);
    check(report && report.ok, name + " type/tap at " + view.width + "x" + view.height + " " + JSON.stringify(report));
  }
  async function assertSheet(name, view) {
    const report = await evalExpr(`(() => {
      const sheet = document.querySelector(".scroll-sheet");
      if (!sheet) return { ok: false, reason: "missing sheet" };
      const body = sheet.querySelector(".sheet-body");
      const footer = sheet.querySelector(".p12-footer");
      const buttons = [...sheet.querySelectorAll("button")].filter((btn) => btn.getClientRects().length);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const off = [];
      const short = [];
      for (const btn of buttons) {
        if (body && body.contains(btn)) btn.scrollIntoView({ block: "nearest", inline: "nearest" });
        const box = btn.getBoundingClientRect();
        const text = (btn.textContent || btn.getAttribute("aria-label") || "").trim();
        if (box.width < 47.5 || box.height < 47.5) short.push(text);
        const clipped = body && body.contains(btn) ? body.getBoundingClientRect() : { left: 0, top: 0, right: vw, bottom: vh };
        const visible = box.left >= clipped.left - 1 && box.right <= clipped.right + 1 && box.top >= clipped.top - 1 && box.bottom <= clipped.bottom + 1;
        const onScreen = box.left >= -1 && box.top >= -1 && box.right <= vw + 1 && box.bottom <= vh + 1;
        if (!visible || !onScreen) off.push({ text, top: box.top, bottom: box.bottom });
      }
      const overlaps = [];
      const boxes = buttons.map((btn) => ({ text: (btn.textContent || "").trim(), box: btn.getBoundingClientRect() }));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].box, b = boxes[j].box;
          const hit = a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
          if (hit) overlaps.push(boxes[i].text + " / " + boxes[j].text);
        }
      }
      let covered = false;
      if (body && footer) {
        const foot = footer.getBoundingClientRect();
        const clip = body.getBoundingClientRect();
        covered = [...body.querySelectorAll("button, .bag-row, .seat-setup-row, .bank-row")].some((row) => {
          const box = row.getBoundingClientRect();
          const shownTop = Math.max(box.top, clip.top);
          const shownBottom = Math.min(box.bottom, clip.bottom);
          return shownBottom > foot.top + 1 && shownTop < foot.bottom - 1 && shownBottom - shownTop > 1;
        });
      }
      return { ok: off.length === 0 && overlaps.length === 0 && !covered && short.length === 0, off, overlaps, covered, short, count: buttons.length };
    })()`);
    check(report && report.ok, name + " at " + view.width + "x" + view.height + " " + JSON.stringify(report));
    await assertType(name, view);
  }

  for (const view of VIEWPORTS) {
    await setViewport(view);
    await open(BASE + "/?debug=1");
    await evalExpr(`localStorage.removeItem("jy_match_save")`);
    await open(BASE + "/?debug=1");
    await assertType("选侠客", view);
    await evalExpr(`document.querySelector(".setup-open")?.click()`);
    await waitFor(`!!document.querySelector(".scroll-sheet")`);
    await assertSheet("对局设置", view);
    await evalExpr(`[...document.querySelectorAll("button")].find((btn) => btn.textContent === "完成")?.click()`);
    await evalExpr(`document.querySelector('[aria-label="音律"]')?.click()`);
    await waitFor(`!!document.querySelector(".scroll-sheet")`);
    await assertSheet("音律", view);
    await evalExpr(`document.querySelector(".p12-close")?.click()`);

    await evalExpr(`document.querySelector(".setup-open")?.click()`);
    await waitFor(`!!document.querySelector(".mode-row")`);
    await evalExpr(`[...document.querySelectorAll(".mode-row button")].find((btn) => btn.textContent.includes("速战"))?.click()`);
    await evalExpr(`[...document.querySelectorAll("button")].find((btn) => btn.textContent === "完成")?.click()`);
    await evalExpr(`document.querySelector(".start-game")?.click()`);
    await waitFor(`!!document.querySelector(".game-stage")`);
    await delay(700);

    await evalExpr(`document.querySelector('[aria-label="音律"], .title-icon-btn')?.click()`);
    const menu = await evalExpr(`!![...document.querySelectorAll("button")].find((btn) => (btn.getAttribute("aria-label") || "").includes("菜单") || (btn.textContent || "").includes("菜单"))`);
    void menu;
    await evalExpr(`(() => {
      const gear = [...document.querySelectorAll("button")].find((btn) => (btn.getAttribute("aria-label") || "") === "菜单" || (btn.textContent || "").includes("菜单"));
      gear?.click();
    })()`);
    await delay(200);
    if (await evalExpr(`!!document.querySelector(".scroll-sheet")`)) await assertSheet("菜单", view);
    await evalExpr(`document.querySelector(".p12-close")?.click()`);

    await evalExpr(`(() => {
      const bag = [...document.querySelectorAll("button")].find((btn) => (btn.textContent || "").includes("行囊") || (btn.getAttribute("aria-label") || "").includes("行囊"));
      bag?.click();
    })()`);
    await delay(200);
    if (await evalExpr(`!!document.querySelector(".scroll-sheet")`)) await assertSheet("行囊", view);
    await evalExpr(`document.querySelector(".p12-close")?.click() || [...document.querySelectorAll("button")].find((btn) => btn.textContent === "收起行囊")?.click()`);

    await evalExpr(`(() => {
      const score = [...document.querySelectorAll("button")].find((btn) => (btn.textContent || "").includes("战况"));
      score?.click();
    })()`);
    await delay(200);
    if (await evalExpr(`document.querySelector(".scroll-sheet")?.getAttribute("aria-label") === "战况" || !!document.querySelector(".score-sheet")`)) {
      await assertSheet("战况", view);
      await evalExpr(`document.querySelector(".score-row")?.click()`);
      await delay(200);
      if (await evalExpr(`!!document.querySelector(".profile-sheet")`)) await assertSheet("侠客谱", view);
    }
    await evalExpr(`document.querySelector(".p12-close")?.click()`);

    await evalExpr(`(() => {
      const input = document.querySelector(".cheat-scroll input");
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(input, "GO2ALLTOOLS");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await delay(80);
    await evalExpr(`document.querySelector(".cheat-scroll .seal-btn")?.click()`);
    await delay(200);
  }

  // Submit one debug cheat from the in-game scroll
  async function cheat(code) {
    await evalExpr(`(() => {
      const input = document.querySelector(".cheat-scroll input");
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(input, ${JSON.stringify(code)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector(".cheat-scroll .seal-btn")?.click();
      return true;
    })()`);
    await delay(200);
  }
  // Expanded shop or bag text stays inside the viewport
  async function assertExpandedItem(where, view) {
    const report = await evalExpr(`(() => {
      const full = document.querySelector(".shop-item-block .item-full, .bag-item-block .item-full");
      const body = full?.closest(".sheet-body");
      if (!full || !body) return { ok: false, reason: "missing expanded description" };
      full.scrollIntoView({ block: "nearest", inline: "nearest" });
      const box = full.getBoundingClientRect();
      const bodyBox = body.getBoundingClientRect();
      const style = getComputedStyle(full);
      const landscape = window.innerWidth > window.innerHeight && window.innerHeight <= 500;
      const capped = !landscape || (box.height <= bodyBox.height + 1 && (style.overflowY === "auto" || style.overflowY === "scroll"));
      const onScreen = box.top >= -1 && box.bottom <= window.innerHeight + 1 && box.left >= -1 && box.right <= window.innerWidth + 1;
      return { ok: capped && onScreen, landscape, capped, onScreen, top: box.top, bottom: box.bottom, height: box.height, body: bodyBox.height, text: full.textContent };
    })()`);
    check(report && report.ok, where + " 左右互搏 description at " + view.width + "x" + view.height + " " + JSON.stringify(report));
  }

  for (const view of VIEWPORTS) {
    let found = false;
    for (let attempt = 0; attempt < 16 && !found; attempt++) {
      await setViewport(view);
      await open(BASE + "/?debug=1");
      await evalExpr(`localStorage.removeItem("jy_match_save")`);
      await open(BASE + "/?debug=1");
      await evalExpr(`document.querySelector(".start-game")?.click()`);
      await waitFor(`!!document.querySelector(".game-stage")`);
      await delay(500);
      await cheat("GO2DOCTOR2");
      await waitFor(`!!document.querySelector(".step-strip")`);
      await evalExpr(`[...document.querySelectorAll(".step-strip button")].find((btn) => btn.textContent.trim() === "3")?.click()`);
      const shopReady = await waitFor(`!!document.querySelector(".shop-row")`, 20000).then(() => true).catch(() => false);
      if (!shopReady) continue;
      found = await evalExpr(`[...document.querySelectorAll(".shop-row b")].some((el) => el.textContent === "左右互搏")`);
      if (!found) continue;
      await evalExpr(`[...document.querySelectorAll(".shop-row")].find((row) => row.textContent.includes("左右互搏"))?.click()`);
      await waitFor(`!!document.querySelector(".shop-item-block .item-full")`);
      await assertExpandedItem("道具铺", view);
    }
    check(found, "shop offers 左右互搏 at " + view.width + "x" + view.height);

    await setViewport(view);
    await open(BASE + "/?debug=1");
    await evalExpr(`localStorage.removeItem("jy_match_save")`);
    await open(BASE + "/?debug=1");
    await evalExpr(`document.querySelector(".start-game")?.click()`);
    await waitFor(`!!document.querySelector(".game-stage")`);
    await delay(500);
    await cheat("GO2ALLTOOLS");
    await evalExpr(`document.querySelector(".hero-medallion")?.click()`);
    await waitFor(`[...document.querySelectorAll("button")].some((btn) => (btn.textContent || "").includes("打开行囊"))`);
    await evalExpr(`[...document.querySelectorAll("button")].find((btn) => (btn.textContent || "").includes("打开行囊"))?.click()`);
    await waitFor(`!!document.querySelector(".bag-row")`);
    await evalExpr(`[...document.querySelectorAll(".bag-row")].find((row) => row.textContent.includes("左右互搏"))?.querySelector(".bag-row-main")?.click()`);
    await waitFor(`!!document.querySelector(".bag-item-block .item-full")`);
    await assertExpandedItem("行囊", view);
  }

  console.log("verify-sheets passed", passed, "checks");
  client.ws.close();
} finally {
  chrome.child.kill("SIGTERM");
}
