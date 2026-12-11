import assert from "node:assert/strict";
import { test } from "node:test";
import { Workspace } from "../app/model/workspace.js";

test("signatures form an immutable, reopenable snapshot collection", () => {
  const workspace = new Workspace();
  assert.equal(workspace.settings.sheet, "channel");

  workspace.set("paper", "a5");
  workspace.set("width", 725);
  workspace.set("direction", "vertical");
  workspace.set("dock", true);
  const first = workspace.sign(1000);

  assert.equal(workspace.signatures.length, 1);
  assert.equal(workspace.lastSignature, first);
  assert.equal(first.settings.sheet, "channel");
  assert.equal(first.settings.paper, "a5");
  assert.equal(first.settings.width, 725);
  assert.equal(first.settings.direction, "vertical");
  assert.equal(first.settings.dock, true);
  assert.equal(first.issued, 1000);
  assert.match(first.code, /^S-\d+$/);

  // 签样后现稿继续改动：快照必须保持签样当时的值。
  workspace.changeSheet("terrace");
  workspace.set("paper", "letter");
  workspace.set("width", 650);
  workspace.set("direction", "horizontal");
  assert.equal(first.settings.sheet, "channel");
  assert.equal(first.settings.paper, "a5");
  assert.equal(first.settings.width, 725);
  assert.equal(first.settings.direction, "vertical");

  // 工作记录里的签样条目携带着编号，且记录的是签样当时的断面归属。
  const signActivity = workspace.activities.find(item => item.kind === "sign");
  assert.equal(signActivity.signatureCode, first.code);
  assert.equal(signActivity.sheet, "channel");

  // 可以按编号重开；未知编号回落到最新签样。
  assert.equal(workspace.signatureFor(first.code), first);
  assert.equal(workspace.signatureFor("S-999"), workspace.lastSignature);
  assert.equal(workspace.signatureFor(""), workspace.lastSignature);

  // 第二次签样独立成档，编号不同，记录归属随当前现稿。
  const second = workspace.sign(2000);
  assert.equal(workspace.signatures.length, 2);
  assert.notEqual(second.code, first.code);
  assert.equal(second.settings.sheet, "terrace");
  assert.equal(second.settings.paper, "letter");
  assert.equal(workspace.signatureFor(first.code), first);
  assert.equal(workspace.signatureFor(second.code), second);
});

test("reset keeps stored signatures but restores the draft sheet and paper", () => {
  const workspace = new Workspace();
  workspace.changeSheet("terrace");
  workspace.set("paper", "a5");
  const signature = workspace.sign(500);
  workspace.reset();
  assert.equal(workspace.settings.sheet, "terrace");
  assert.equal(workspace.settings.paper, "a5");
  assert.equal(workspace.settings.width, 940);
  assert.equal(workspace.settings.drawing, 510);
  assert.equal(workspace.signatures.length, 1);
  assert.equal(workspace.signatures[0], signature);
  assert.equal(signature.settings.sheet, "terrace");
});
