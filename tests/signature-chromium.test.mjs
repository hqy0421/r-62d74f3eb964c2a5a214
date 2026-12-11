import assert from "node:assert/strict";
import { test } from "node:test";
import { openLab, waitFor } from "./chrome.mjs";

function mediaBoxMm(pdfBuffer) {
  const ascii = pdfBuffer.toString("latin1");
  const match = ascii.match(/\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/);
  if (!match) return null;
  const [, x1, y1, x2, y2] = match.map(Number);
  return { widthMm: (x2 - x1) * 25.4 / 72, heightMm: (y2 - y1) * 25.4 / 72 };
}

test("暂存签样是不可变快照：重开显示签样时图件纸型版式，退出回到现稿与检视位置，打印交付选定版本", async context => {
  const lab = await openLab({ built: process.env.LAB_BUILT === "1" });
  const page = await lab.page();
  context.after(async () => {
    await page.close().catch(() => {});
    await lab.close();
  });

  await waitFor(() => page.evaluate(() => Boolean(document.querySelector(".survey-frame"))), "the workbench");

  // 签样时：默认断面就是「北侧引渠断面」，先定下一组可核对的纸型与版式。
  await page.evaluate(() => {
    const setSelect = (field, value) => {
      const el = document.querySelector(`select[data-field="${field}"]`);
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const setRange = (field, value) => {
      const el = document.querySelector(`input[data-field="${field}"]`);
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    setSelect("paper", "a5");
    setSelect("direction", "vertical");
    setSelect("border", "wide");
    setRange("width", 725);
    setRange("zoom", 110);
    document.querySelector('[data-action="dock"]').click();
  });

  await page.evaluate(() => document.querySelector('[data-action="sign"]').click());
  const code = await page.evaluate(() =>
    document.querySelector("li.activity-sign button.activity-open")?.dataset.code ?? null);
  assert.match(code ?? "", /^S-\d+$/);

  // 签样后把现稿切到南段阶地，并改动纸型、版式与检视位置。
  await page.evaluate(() => {
    const setSelect = (field, value) => {
      const el = document.querySelector(`select[data-field="${field}"]`);
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const setRange = (field, value) => {
      const el = document.querySelector(`input[data-field="${field}"]`);
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    setSelect("sheet", "terrace");
    setSelect("paper", "letter");
    setSelect("direction", "horizontal");
    setSelect("border", "slim");
    setRange("width", 650);
    setRange("zoom", 100);
    document.querySelector('[data-action="dock"]').click();
    setSelect("station-jump", "N05");
    setSelect("region", "annotations");
    window.scrollTo(0, 800);
  });

  const beforeEntry = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    region: document.querySelector('select[data-field="region"]').value,
    station: document.querySelector('select[data-field="station-jump"]').value,
    sheet: document.querySelector('select[data-field="sheet"]').value
  }));
  assert.deepEqual(beforeEntry, { y: 800, region: "annotations", station: "N05", sheet: "terrace" });

  // 从工作记录重开暂存签样（此前样张面板从未打开）。
  await page.evaluate(signCode => {
    document.querySelector(`li.activity-sign button.activity-open[data-code="${signCode}"]`).click();
  }, code);
  await waitFor(() => page.evaluate(signCode => {
    const panel = document.querySelector("#proof-panel");
    const doc = document.querySelector(".paper-document");
    return panel?.dataset.mode === "signature" && doc?.dataset.signature === signCode;
  }, code), "signed snapshot review");

  const signed = await page.evaluate(signCode => {
    const panel = document.querySelector("#proof-panel");
    const doc = document.querySelector(".paper-document");
    const facts = doc.querySelector(".print-facts").textContent;
    return {
      panelMode: panel.dataset.mode,
      panelSignature: panel.dataset.signature,
      doc: {
        version: doc.dataset.version,
        signature: doc.dataset.signature,
        sheet: doc.dataset.sheet,
        paper: doc.dataset.paper,
        h2: doc.querySelector(".paper-header h2").textContent,
        footerTag: doc.querySelector(".paper-footer span").textContent,
        footerArea: doc.querySelectorAll(".paper-footer span")[1].textContent
      },
      facts,
      pageRule: document.querySelector('style[data-proof-page]').textContent,
      exitVisible: !document.querySelector('.proof-header [data-action="exit-signature"]').hidden,
      liveSheet: document.querySelector('select[data-field="sheet"]').value,
      liveRegion: document.querySelector('select[data-field="region"]').value,
      liveStation: document.querySelector('select[data-field="station-jump"]').value,
      benchTitle: document.querySelector(".survey-frame .frame-title").textContent
    };
  }, code);

  assert.equal(signed.panelMode, "signature");
  assert.equal(signed.panelSignature, code);
  assert.deepEqual(signed.doc, {
    version: "signature",
    signature: code,
    sheet: "channel",
    paper: "A5",
    h2: "北侧引渠断面",
    footerTag: `签样编号 ${code}`,
    footerArea: "128 mm × 190 mm 可用区域"
  });
  for (const token of [code, "LC–014", "北侧引渠断面", "A5", "725 px", "110%", "竖排", "宽边条", "支渠侧图"]) {
    assert.ok(signed.facts.includes(token), `签样纸面应包含 ${token}`);
  }
  assert.match(signed.pageRule, /@page \{ size: A5 portrait; margin: 10mm; \}/);
  assert.equal(signed.exitVisible, true);
  // 检视签样不得改写现稿与检视位置。
  assert.equal(signed.liveSheet, "terrace");
  assert.equal(signed.liveRegion, "annotations");
  assert.equal(signed.liveStation, "N05");
  assert.equal(signed.benchTitle, "南段阶地断面");

  // 退出签样检视：回到当前现稿样张，并恢复进入前的滚动与检视选择。
  await page.evaluate(() => document.querySelector('.proof-header [data-action="exit-signature"]').click());
  await waitFor(() => page.evaluate(() => {
    const panel = document.querySelector("#proof-panel");
    const doc = document.querySelector(".paper-document");
    return panel?.dataset.mode === "draft" && doc?.dataset.sheet === "terrace" && doc?.dataset.signature === "";
  }), "draft restored");

  const afterExit = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    region: document.querySelector('select[data-field="region"]').value,
    station: document.querySelector('select[data-field="station-jump"]').value,
    sheet: document.querySelector('select[data-field="sheet"]').value,
    h2: document.querySelector(".paper-document .paper-header h2").textContent,
    facts: document.querySelector(".paper-document .print-facts").textContent
  }));
  assert.ok(Math.abs(afterExit.y - beforeEntry.y) <= 2, `滚动位置应恢复到 ${beforeEntry.y}，实际 ${afterExit.y}`);
  assert.equal(afterExit.region, beforeEntry.region);
  assert.equal(afterExit.station, beforeEntry.station);
  assert.equal(afterExit.sheet, beforeEntry.sheet);
  assert.equal(afterExit.h2, "南段阶地断面");
  assert.ok(afterExit.facts.includes("LC–027") && afterExit.facts.includes("Letter") && afterExit.facts.includes("650 px"));
  assert.ok(!afterExit.facts.includes(code), "现稿纸面不得携带签样编号");

  // 现稿打印：CDP 出 PDF，页面尺寸跟随现稿纸型 Letter（612 × 792 pt）。
  const draftPdf = await page.cdp.send("Page.printToPDF", { preferCSSPageSize: true });
  assert.match(Buffer.from(draftPdf.data, "base64").toString("ascii", 0, 8), /^%PDF-/);
  const draftBox = mediaBoxMm(Buffer.from(draftPdf.data, "base64"));
  assert.ok(draftBox && Math.abs(draftBox.widthMm - 215.9) < 2 && Math.abs(draftBox.heightMm - 279.4) < 2,
    `现稿 PDF 应为 Letter，实际 ${JSON.stringify(draftBox)}`);

  // 再从样张面板内的「查看签样」入口重开同一份签样并打印：A5 页面 + 编号快照。
  const reopenReady = await page.evaluate(signCode => {
    const button = document.querySelector('.proof-header [data-action="open-signature"]');
    if (!button || button.hidden || button.dataset.code !== signCode) return false;
    button.click();
    return true;
  }, code);
  assert.equal(reopenReady, true);
  await waitFor(() => page.evaluate(signCode =>
    document.querySelector("#proof-panel")?.dataset.mode === "signature" &&
    document.querySelector(".paper-document")?.dataset.signature === signCode, code), "signature reopened");

  const signPdf = await page.cdp.send("Page.printToPDF", { preferCSSPageSize: true });
  assert.match(Buffer.from(signPdf.data, "base64").toString("ascii", 0, 8), /^%PDF-/);
  const signBox = mediaBoxMm(Buffer.from(signPdf.data, "base64"));
  assert.ok(signBox && Math.abs(signBox.widthMm - 148) < 2 && Math.abs(signBox.heightMm - 210) < 2,
    `签样 PDF 应为 A5，实际 ${JSON.stringify(signBox)}`);

  assert.deepEqual(page.errors, []);
});
