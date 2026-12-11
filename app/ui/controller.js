import { setText } from "../core/dom.js";
import { Bench } from "../layout/viewport.js";
import { LayoutMonitor } from "../measure/monitor.js";
import { Workspace } from "../model/workspace.js";
import { findProtocol, replayProtocol } from "../trials/protocol.js";
import { TrialRunner } from "../trials/runner.js";
import { TrialHistory } from "../trials/history.js";
import { downloadRecord } from "../trials/records.js";
import { Controls } from "./controls.js";
import { Inspector } from "./inspector.js";
import { Shell } from "./shell.js";
import { TrialView } from "./trial-view.js";

const toggleActions = {
  dock: "调整标注停靠",
  folded: "调整标注开合",
  flipped: "调整内图框位置",
  parallel: "调整并排工位"
};

export class Desk {
  constructor(root) {
    this.root = root;
    this.workspace = new Workspace();
    this.bench = new Bench();
    this.controls = new Controls();
    this.inspector = new Inspector();
    this.trials = new TrialView(this.controls.trialFields);
    this.shell = new Shell(root, this.controls.element, this.bench.element, this.inspector.element, this.trials.element);
    this.history = new TrialHistory();
    this.monitor = new LayoutMonitor(reading => this.onGeometry(reading));
    this.runner = new TrialRunner(this.workspace, this.bench, () => this.render(), (step, index) =>
      this.trials.advance(step, index));
    this.proof = null;
    this.proofReturn = null;
    this.trialId = "width";

    root.addEventListener("click", event => this.handleClick(event));
    root.addEventListener("input", event => {
      if (event.target.type === "range") this.applyField(event.target);
    });
    root.addEventListener("change", event => {
      if (event.target.tagName === "SELECT") this.applyField(event.target);
    });
    this.shell.showActivity(this.workspace);
    this.refreshTrials();
    this.render();
  }

  refreshTrials() {
    this.trials.update(this.history, this.workspace.settings.sheet, this.trialId, this.runner.running);
  }

  render() {
    const frame = this.bench.sync(this.workspace);
    this.controls.update(this.workspace, this.runner.running);
    this.monitor.attach(frame, this.bench.stageHost);
    this.monitor.queue("work");
    if (this.proof && !this.proof.element.hidden && !this.runner.running) {
      this.proof.sync(this.workspace);
    }
    return frame;
  }

  onGeometry(reading) {
    this.inspector.update(reading, this.workspace.selection);
    this.history.appendReading(reading);
    this.refreshTrials();
  }

  applyField(input) {
    const field = input.dataset.field;
    if (field === "station-jump") {
      if (input.value) {
        this.pickStation(input.value);
      } else {
        this.workspace.pickNote(null);
        this.render();
      }
      return;
    }
    if (field === "protocol") {
      this.trialId = input.value;
      this.refreshTrials();
      return;
    }
    if (field === "sheet") {
      if (this.workspace.changeSheet(input.value)) {
        this.shell.showActivity(this.workspace, "已更换底稿");
        this.refreshTrials();
      }
    } else if (field === "region") {
      this.workspace.select(input.value);
    } else {
      this.workspace.set(field, input.value);
    }
    this.render();
  }

  async runTrial(protocol) {
    if (this.runner.running) return;
    this.trials.showSteps([]);
    setText(this.trials.progress, "正在运行");
    const pending = this.runner.run(protocol);
    this.controls.update(this.workspace, true);
    const result = await pending;
    if (result) {
      this.history.store(result);
      this.workspace.record("run", protocol.label);
    }
    this.shell.showActivity(this.workspace, result ? "已记录步进" : "已中止步进");
    setText(this.trials.progress, result ? `已完成 ${result.steps.length} 步` : "已中止");
    this.controls.update(this.workspace, false);
    this.refreshTrials();
    this.render();
  }

  async ensureProof() {
    if (!this.proof) {
      this.proofLoading ??= import("../proof/view.js").then(({ ProofView }) => {
        this.proof = new ProofView();
        this.shell.proofHost.append(this.proof.element);
      });
      await this.proofLoading;
    }
  }

  async openProof() {
    await this.ensureProof();
    // 「查看样张」交付当前现稿：始终按工作区当前设置组版。
    this.proof.openDraft(this.workspace.settings, this.workspace.lastSignature);
    this.proof.element.scrollIntoView({ block: "nearest" });
  }

  async openSignature(code) {
    const signature = this.workspace.signatureFor(code);
    if (!signature) return;
    // 进入签样检视前记下原现稿页面位置，退出时回到原来的检视位置。
    if (!this.proof || this.proof.mode !== "signature") {
      this.proofReturn = { x: window.scrollX, y: window.scrollY };
    }
    await this.ensureProof();
    // 签样检视只装载签样时的快照设置，不触碰工作区现稿与选中状态。
    this.proof.openSignature(signature);
    this.proof.element.scrollIntoView({ block: "nearest" });
  }

  exitSignatureReview() {
    if (!this.proof) return;
    this.proof.showDraft(this.workspace.settings, this.workspace.lastSignature);
    const saved = this.proofReturn;
    this.proofReturn = null;
    if (saved) window.scrollTo(saved.x, saved.y);
  }

  pickStation(station) {
    this.workspace.pickNote(station);
    this.workspace.select("notes");
    this.render();
    this.bench.locateNote();
  }

  toggle(action) {
    this.workspace.set(action, !this.workspace.settings[action]);
    this.workspace.record(action, toggleActions[action]);
    this.shell.showActivity(this.workspace, toggleActions[action]);
    this.render();
  }

  handleClick(event) {
    const target = event.target.closest("button[data-action]");
    if (!target || !this.root.contains(target)) return;
    const { action, station } = target.dataset;
    if (Object.hasOwn(toggleActions, action)) {
      this.toggle(action);
      return;
    }
    switch (action) {
      case "station":
        this.pickStation(station);
        break;
      case "run":
        this.runTrial(findProtocol(this.trialId));
        break;
      case "replay":
        this.runTrial(replayProtocol());
        break;
      case "cancel":
        this.runner.cancel();
        break;
      case "proof":
        this.openProof();
        break;
      case "open-signature":
        this.openSignature(target.dataset.code);
        break;
      case "exit-signature":
        this.exitSignatureReview();
        break;
      case "close-proof":
        this.proof.close();
        break;
      case "print":
        window.print();
        break;
      case "sign": {
        const signature = this.workspace.sign();
        this.shell.showActivity(this.workspace, `已暂存 ${signature.code}`);
        this.render();
        break;
      }
      case "reset":
        this.workspace.reset();
        this.shell.showActivity(this.workspace, "已恢复版面");
        this.render();
        break;
      case "clear":
        this.history.clear();
        this.refreshTrials();
        break;
      case "download-trial": {
        const latest = this.trials.impact.run;
        if (latest) downloadRecord(latest);
        break;
      }
    }
  }
}
