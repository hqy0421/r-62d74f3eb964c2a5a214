import { button, node, setText, text } from "../core/dom.js";
import { millimetres } from "../core/format.js";
import { findSheet } from "../model/catalog.js";
import { proofChecklist } from "./calibration.js";
import { composeProof } from "./document.js";
import { paperFor } from "./paper.js";

// proof.chosen.id 取的是纸型标签，映射到 CSS @page 的页面尺寸关键字。
const pageSizes = { A4: "A4", A5: "A5", Letter: "letter" };

export class ProofView {
  constructor() {
    this.mode = "draft";
    this.activeSignature = null;

    this.pageStyle = node("style", { "data-proof-page": "proof-page" });
    document.head.append(this.pageStyle);

    this.title = text("h2", "样张检视", "proof-title");
    this.modeBadge = text("span", "", "proof-mode-badge");
    this.summary = text("p", "", "proof-summary");
    this.signature = text("p", "", "proof-status");
    this.preview = node("div", { class: "proof-render" });
    this.preflight = node("div");

    this.openSignatureButton = button("查看签样", "open-signature", "button button-plain proof-open-signature");
    this.openSignatureButton.hidden = true;
    this.exitSignatureButton = button("退出签样检视", "exit-signature", "button button-plain proof-exit-signature");
    this.exitSignatureButton.hidden = true;
    this.printButton = button("打印样张", "print", "button button-primary");
    this.closeButton = button("关闭检视", "close-proof", "button button-plain");

    this.element = node("section", {
      class: "proof-panel panel",
      id: "proof-panel",
      hidden: true,
      "data-mode": "draft",
      "data-print-target": "draft"
    }, [
      node("header", { class: "panel-header proof-header" }, [
        node("div", { class: "proof-heading" }, [
          node("div", { class: "proof-title-row" }, [this.title, this.modeBadge]),
          this.summary,
          this.signature
        ]),
        node("div", { class: "proof-actions" }, [
          this.openSignatureButton,
          this.exitSignatureButton,
          this.printButton,
          this.closeButton
        ])
      ]),
      this.preview,
      this.preflight
    ]);
  }

  renderDocument(settings, signature) {
    const proof = composeProof(settings, signature);
    const { paper, chosen } = proof;
    this.preview.replaceChildren(proof.element);
    this.preflight.replaceChildren(proofChecklist(findSheet(settings.sheet), paper, settings));
    setText(this.summary, `${paper.label} · ${millimetres(paper.width)} × ${millimetres(paper.height)} · 预计适配 ${chosen.ratio}%`);
    const pageSize = pageSizes[chosen.id] ?? "A4";
    this.pageStyle.textContent = `@page { size: ${pageSize} portrait; margin: ${paper.margin}mm; }`;
    return proof;
  }

  // 「查看样张」：始终装载当前现稿设置，文档不携带任何签样编号。
  openDraft(settings, latestSignature) {
    this.element.hidden = false;
    this.showDraft(settings, latestSignature);
  }

  showDraft(settings, latestSignature) {
    this.mode = "draft";
    this.activeSignature = null;
    this.element.dataset.mode = "draft";
    this.element.dataset.printTarget = "draft";
    this.element.removeAttribute("data-signature");
    this.renderDocument(settings, null);

    setText(this.title, "样张检视");
    setText(this.modeBadge, "现稿 · 按当前设置出图");
    this.exitSignatureButton.hidden = true;
    this.printButton.setAttribute("aria-label", "打印当前现稿样张");

    if (latestSignature) {
      setText(this.signature, `当前为现稿样张；已暂存签样 ${latestSignature.code} 的图件、纸型与版式已锁定，可重开核对。`);
      setText(this.openSignatureButton, `查看签样 ${latestSignature.code}`);
      this.openSignatureButton.dataset.code = latestSignature.code;
      this.openSignatureButton.hidden = false;
    } else {
      setText(this.signature, "未暂存签样");
      this.openSignatureButton.dataset.code = "";
      this.openSignatureButton.hidden = true;
    }
  }

  // 重开暂存签样：只用签样当时的设置快照组版，绝不读取现稿。
  openSignature(signature) {
    this.element.hidden = false;
    this.showSignature(signature);
  }

  showSignature(signature) {
    this.mode = "signature";
    this.activeSignature = signature;
    this.element.dataset.mode = "signature";
    this.element.dataset.signature = signature.code;
    this.element.dataset.printTarget = signature.code;
    this.renderDocument(signature.settings, signature);

    const sheet = findSheet(signature.settings.sheet);
    const paper = paperFor(signature.settings.paper);
    setText(this.title, "签样检视");
    setText(this.modeBadge, `${signature.code} · 签样时快照`);
    setText(this.signature,
      `签样编号 ${signature.code} · ${sheet.name}（${sheet.code}）· 纸型 ${paper.label}。画面与打印均为暂存当时的图件、纸型和版式，现稿改动不会影响本签样。`);
    this.openSignatureButton.hidden = true;
    this.exitSignatureButton.hidden = false;
    this.printButton.setAttribute("aria-label", `打印签样 ${signature.code}`);
  }

  // 工作台重绘时调用：现稿模式跟随当前设置；签样模式保持快照不动。
  sync(workspace) {
    if (this.mode === "signature") return;
    this.showDraft(workspace.settings, workspace.lastSignature);
  }

  close() {
    this.element.hidden = true;
    this.mode = "draft";
    this.activeSignature = null;
  }
}
