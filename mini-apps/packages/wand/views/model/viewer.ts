import {
  Box3,
  Camera,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { Viewer } from "../mount.js";
import { button, element } from "../fields.js";
import { readModel } from "./glb.js";
import "./viewer.css";

type Model = Awaited<ReturnType<typeof readModel>>;

function lighting(renderer: WebGLRenderer, scene: Scene) {
  const environment = new RoomEnvironment();
  const generator = new PMREMGenerator(renderer);
  // A small map is enough for blurred reflections and reduces first-frame
  // work on software WebGL. The canvas keeps its full resolution.
  const texture = generator.fromScene(environment, 0.055, 0.1, 100, {
    size: 64,
  });
  generator.dispose();
  environment.dispose();
  scene.environment = texture.texture;
  scene.environmentIntensity = 0.72;
  scene.add(new HemisphereLight(0xfffaf5, 0xffe3c6, 0.7));
  const key = new DirectionalLight(0xfff8ec, 1.25);
  key.position.set(-4, 6, 4);
  const rim = new DirectionalLight(0xffead2, 1.45);
  rim.position.set(4, 4, -2);
  scene.add(key, rim);
  return texture;
}

function pickAt(
  event: PointerEvent,
  camera: Camera,
  frame: HTMLElement,
  model: Model,
) {
  const bounds = frame.getBoundingClientRect();
  const pointer = new Vector2(
    (2 * (event.clientX - bounds.left)) / bounds.width - 1,
    1 - (2 * (event.clientY - bounds.top)) / bounds.height,
  );
  const ray = new Raycaster();
  ray.setFromCamera(pointer, camera);
  const hit = ray.intersectObject(model.scene, true)[0];
  return hit && model.part(hit.object);
}

export const modelView: Viewer = (parent, selectable, select) => {
  const frame = element("div");
  frame.className = "frame";
  const reset = button("Reset view");
  const marker = element("span");
  marker.className = "marker";
  const hint = element("span", "Drag to rotate");
  hint.className = "hint";
  const parts = element("fieldset");
  parts.className = "parts";
  parts.hidden = frame.hidden = true;
  const canvas = element("canvas");
  canvas.setAttribute("aria-label", "3D model");
  frame.append(canvas, marker, reset, hint);
  parent.append(frame);
  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.05, 30);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 1.35;
  controls.maxDistance = 9;
  let renderer: WebGLRenderer | undefined;
  let texture: ReturnType<typeof lighting> | undefined;
  let model: Model | undefined;
  let selected: string | null;
  let enabled = false;
  let generation = 0;
  let distance = 4;
  let start: Vector2 | undefined;
  function draw() {
    renderer?.render(scene, camera);
    const part = selected ? model?.parts.get(selected) : undefined;
    marker.hidden = !part;
    if (!part) return;
    const center = new Box3()
      .setFromObject(part)
      .getCenter(new Vector3())
      .project(camera);
    marker.textContent = selected;
    marker.hidden =
      Math.abs(center.x) > 1 ||
      Math.abs(center.y) > 1 ||
      Math.abs(center.z) > 1;
    const direction = center.x > 0.15 ? -1 : 1;
    const x = ((center.x + 1) * frame.clientWidth) / 2;
    const y = ((1 - center.y) * frame.clientHeight) / 2;
    marker.classList.toggle("left", direction === -1);
    marker.style.left = `${x}px`;
    marker.style.top = `${y}px`;
  }
  function home() {
    camera.position.set(0.22, 0.2, 1).normalize().multiplyScalar(distance);
    controls.update();
    draw();
  }
  function resize() {
    const aspect = frame.clientWidth / (frame.clientHeight || 1);
    if (!aspect) return;
    renderer?.setSize(frame.clientWidth, frame.clientHeight, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const previous = distance;
    distance = 4.35 / Math.min(1, aspect);
    camera.position.multiplyScalar(distance / previous);
    draw();
  }
  home();
  reset.onclick = home;
  controls.addEventListener("change", draw);
  const observer = new ResizeObserver(resize);
  observer.observe(frame);
  canvas.onpointerdown = (event) => {
    start = event.isPrimary
      ? new Vector2(event.clientX, event.clientY)
      : undefined;
  };
  canvas.onpointerup = (event) => {
    if (
      !start ||
      !model ||
      !selectable ||
      !enabled ||
      start.distanceTo(new Vector2(event.clientX, event.clientY)) > 5
    )
      return;
    const part = pickAt(event, camera, frame, model);
    if (part) select(part);
  };
  function clear() {
    generation++;
    if (model) {
      scene.remove(model.scene);
      model.dispose();
      model = undefined;
    }
    parts.replaceChildren();
    frame.hidden = parts.hidden = true;
    marker.hidden = true;
  }
  function update(part: string | null, ready: boolean) {
    const changed = selected !== part;
    selected = part;
    enabled = ready;
    parts.disabled = !ready;
    for (const item of parts.querySelectorAll("button"))
      item.setAttribute("aria-pressed", String(item.value === part));
    if (changed) draw();
  }
  return {
    parts,
    clear,
    update,
    async load(glb) {
      const request = ++generation;
      const parsed = await readModel(glb);
      if (request !== generation) {
        parsed.dispose();
        return;
      }
      const bounds = new Box3().setFromObject(parsed.scene);
      const extent = Math.max(...bounds.getSize(new Vector3()).toArray());
      if (!Number.isFinite(extent) || extent <= 0) {
        parsed.dispose();
        throw new Error("The model is empty.");
      }
      model = parsed;
      const factor = 2 / extent;
      model.scene.position
        .sub(bounds.getCenter(new Vector3()))
        .multiplyScalar(factor);
      model.scene.scale.multiplyScalar(factor);
      scene.add(model.scene);
      if (selectable) {
        parts.hidden = false;
        parts.append(element("legend", "Parts"));
        if (!model.parts.size)
          parts.append(element("span", "No uniquely named parts."));
        for (const name of model.parts.keys()) {
          const part = button(name);
          part.value = name;
          part.onclick = () => {
            if (parsed === model && enabled) select(name);
          };
          parts.append(part);
        }
      }
      // Keep the keyboard-accessible part list and form usable without WebGL.
      if (!renderer) {
        renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        texture = lighting(renderer, scene);
      }
      frame.hidden = false;
      resize();
      update(selected, enabled);
    },
    dispose() {
      clear();
      observer.disconnect();
      controls.dispose();
      texture?.dispose();
      renderer?.dispose();
    },
  };
};
