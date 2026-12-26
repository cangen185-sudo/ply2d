import { expect, it } from "vitest";
import { blitCachedSprite, createTurntableCache } from "../src/cache.js";
import { applyOutlines, createVolume, packRgba } from "../src/index.js";
import { createScene } from "../src/scene.js";

it("picks each instance of a cached pose and forgets it on the next frame", () => {
  const color = packRgba(90, 120, 230);
  const cache = createTurntableCache((stage, _angle, x, y) => {
    for (let dx = -1; dx <= 1; dx++) stage.setPixel(x + dx, y, color, 50, 128 | 7);
  }, { size: 8, outline: false });
  for (const mixed of [false, true]) {
    const scene = createScene(32, 32, { outline: false, shadows: false });
    if (mixed) scene.add({ id: "back", volume: createVolume(6, 6, 6).fillBox(0, 0, 0, 5, 5, 5, [220, 0, 0]).build() });
    scene.add({ id: "center", cache });
    scene.add({ id: "clipped", cache, x: -16 });
    scene.render();
    expect(scene.stage.buf32[16 * 32 + 16]).toBe(color);
    expect(scene.pick(16, 16)?.id).toBe("center");
    expect(scene.pick(0, 16)?.id).toBe("clipped");
    // Cached sprites leave no IDs in the stage; scene.pick finds them from the drawn sprites.
    scene.remove("center");
    scene.remove("clipped");
    scene.render();
    expect(scene.pick(0, 16)).toBeNull();
    expect(scene.pick(16, 16)?.id).toBe(mixed ? "back" : undefined);
  }
});

it("does not pick an outline or a cached pixel hidden by a live surface", () => {
  const cache = createTurntableCache((stage, _angle, x, y) => {
    stage.setPixel(x, y, packRgba(20, 210, 20), -100, 128);
  }, { size: 8, outline: true });
  const scene = createScene(32, 32, { outline: false, shadows: false });
  scene.add({ id: "cached", cache });
  scene.render();
  expect(scene.pick(16, 16)?.id).toBe("cached");
  expect(scene.pick(15, 16)).toBeNull();
  scene.add({ id: "front", volume: createVolume(6, 6, 6).fillBox(0, 0, 0, 5, 5, 5, [220, 0, 0]).build() });
  scene.render();
  expect(scene.pick(16, 16)?.id).toBe("front");
});

it("keeps colour-only cached pixels pickable and lets an outline hide the cached sprite behind it", () => {
  for (const depth of [5, -2e8]) {
    const flat = createTurntableCache((stage, _angle, x, y) => {
      for (let dx = -2; dx <= 2; dx++) stage.setPixel(x + dx, y, packRgba(20, 210, 20), depth, 0);
    }, { size: 16, outline: false });
    const scene = createScene(32, 32, { outline: false, shadows: false });
    scene.add({ id: "flat", cache: flat });
    scene.render();
    expect(scene.pick(16, 16)?.id).toBe("flat");
    expect(scene.pick(18, 16)?.id).toBe("flat");
  }
  const cache = createTurntableCache((stage, _angle, x, y) => {
    for (let dx = -3; dx <= 3; dx++) stage.setPixel(x + dx, y, packRgba(20, 210, 20), 0, 128);
  }, { size: 16, outline: true });
  const scene = createScene(32, 32, { outline: false, shadows: false });
  scene.add({ id: "back", cache });
  scene.add({ id: "front", cache, y: -2 });
  scene.render();
  // Row 15 is the front sprite's outline drawn over the back sprite's outline.
  expect(scene.stage.buf32[15 * 32 + 16]).toBe(packRgba(22, 26, 32));
  expect(scene.pick(16, 15)).toBeNull();
  expect(scene.pick(16, 16)?.id).toBe("back");
});

it("picks a solid pixel drawn over an outline before the stage is baked", async () => {
  const { bakeSpanSprite } = await import("../src/cache.js");
  const { createStage } = await import("../src/stage.js");
  const solid = packRgba(20, 210, 20);
  const scratch = createStage(16, 16);
  scratch.clearFull(0);
  scratch.setPixel(8, 8, solid, 1, 128);
  applyOutlines(scratch);
  // (9, 8) is the outline just right of the solid. Draw a nearer solid over it.
  scratch.setPixel(9, 8, solid, 2, 128);
  const sprite = bakeSpanSprite(scratch, 8, 8);
  // Hand the baked sprite to the scene as is, without baking it again.
  const cache = { steps: 1, get: () => sprite, clear() {}, stats: () => ({ hits: 0, misses: 0, steps: 1 }) };
  const scene = createScene(32, 32, { outline: false, shadows: false });
  scene.add({ id: "baked", cache });
  scene.render();
  expect(scene.stage.buf32[16 * 32 + 17]).toBe(solid);
  expect(scene.pick(17, 16)?.id).toBe("baked");
  expect(scene.pick(7, 16)).toBeNull();
});

it("picks pixels drawn over an outline in the outline colour itself", async () => {
  const { bakeSpanSprite } = await import("../src/cache.js");
  const { createStage } = await import("../src/stage.js");
  const solid = packRgba(20, 210, 20);
  const black = packRgba(0, 0, 0);
  const scratch = createStage(16, 16);
  scratch.clearFull(0);
  scratch.setPixel(8, 8, solid, 1, 128);
  applyOutlines(scratch, { outlineCol: black });
  // Replace the outlines on both sides with nearer colour-only pixels of the same colour.
  scratch.setPixel(9, 8, black, 2);
  scratch.setPixel(7, 8, black, 2);
  const sprite = bakeSpanSprite(scratch, 8, 8);
  const cache = { steps: 1, get: () => sprite, clear() {}, stats: () => ({ hits: 0, misses: 0, steps: 1 }) };
  const scene = createScene(32, 32, { outline: false, shadows: false });
  scene.add({ id: "baked", cache });
  scene.render();
  expect(scene.stage.buf32[16 * 32 + 17]).toBe(black);
  expect(scene.pick(17, 16)?.id).toBe("baked");
  expect(scene.pick(15, 16)?.id).toBe("baked");
  expect(scene.pick(16, 16)?.id).toBe("baked");
});

it.each([
  { clipped: false, ignoreZ: true },
  { clipped: true, ignoreZ: true },
  { clipped: false, ignoreZ: false },
  { clipped: true, ignoreZ: false },
])("picks a same-colour cached blit over an outline (clipped=$clipped, ignoreZ=$ignoreZ)", ({ clipped, ignoreZ }) => {
  const black = packRgba(0, 0, 0);
  const solid = createTurntableCache((stage, _angle, x, y) => {
    for (let dx = 0; dx < 4; dx++) stage.setPixel(x + dx, y, black, 1);
  }, { size: 8, outline: false }).get(0);
  const cache = createTurntableCache((stage, _angle, x, y) => {
    stage.setPixel(x, y, packRgba(20, 210, 20), 1, 128);
    stage.setPixel(x + 1, y, packRgba(220, 30, 30), 1);
    applyOutlines(stage, { outlineCol: black });
    // 1 + EPSILON wins the depth test but rounds back to 1 in the Float32 buffer.
    blitCachedSprite(stage, solid, x + 1, y, ignoreZ ? 0 : Number.EPSILON, { ignoreZ });
  }, { size: clipped ? 8 : 16, outline: false });
  const scene = createScene(32, 32, { outline: false, shadows: false });
  const actor = scene.add({ id: "baked", cache });
  scene.render();
  expect(scene.pick(17, 16)).toBe(actor);
  expect(scene.pick(15, 16)).toBeNull();
});

it("picks a pixel overwritten by direct writes to the stage buffers", async () => {
  const { bakeSpanSprite } = await import("../src/cache.js");
  const { createStage } = await import("../src/stage.js");
  const solid = packRgba(20, 210, 20);
  const red = packRgba(220, 30, 30);
  const scratch = createStage(16, 16);
  scratch.clearFull(0);
  scratch.setPixel(8, 8, solid, 1, 128);
  applyOutlines(scratch);
  const i = 8 * 16 + 9;
  scratch.buf32[i] = red;
  scratch.zBuf[i] = 2;
  scratch.idBuf[i] = 256;
  scratch.markDirty(9, 8, 9, 8);
  const sprite = bakeSpanSprite(scratch, 8, 8);
  const cache = { steps: 1, get: () => sprite, clear() {}, stats: () => ({ hits: 0, misses: 0, steps: 1 }) };
  const scene = createScene(32, 32, { outline: false, shadows: false });
  scene.add({ id: "baked", cache });
  scene.render();
  expect(scene.stage.buf32[16 * 32 + 17]).toBe(red);
  expect(scene.pick(17, 16)?.id).toBe("baked");
  expect(scene.pick(7, 16)).toBeNull();
});
