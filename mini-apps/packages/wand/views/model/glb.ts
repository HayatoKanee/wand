import { LoadingManager, Mesh, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { partName } from "../../src/interaction-schema.js";

// Only static, self-contained solids. The product server supplies GLB bytes,
// never a URL to fetch from a user's browser.
export async function readModel(data: string) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const word = (offset: number) => view.getUint32(offset, true);
  const size = word(12);
  if (
    word(0) !== 0x46546c67 ||
    word(4) !== 2 ||
    word(8) !== bytes.length ||
    word(16) !== 0x4e4f534a ||
    size + 28 >= bytes.length ||
    word(size + 24) !== 0x004e4942 ||
    word(size + 20) + size + 28 !== bytes.length
  )
    throw new Error("Invalid GLB container.");
  const json = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + size)),
  );
  const length = json.buffers?.[0]?.byteLength;
  if (
    json.asset?.version !== "2.0" ||
    !Array.isArray(json.buffers) ||
    json.buffers.length !== 1 ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > word(size + 20) ||
    word(size + 20) - length > 3 ||
    json.buffers[0].uri !== undefined ||
    json.images?.length ||
    json.textures?.length ||
    json.animations?.length ||
    json.skins?.length ||
    json.extensionsRequired?.length ||
    !Array.isArray(json.nodes) ||
    json.nodes.length > 512 ||
    !Array.isArray(json.meshes) ||
    json.meshes.length > 512 ||
    json.meshes.some(
      (item: { primitives: { mode?: number; targets?: unknown[] }[] }) =>
        !Array.isArray(item.primitives) ||
        item.primitives.length > 128 ||
        item.primitives.some(
          (p) => (p.mode !== undefined && p.mode !== 4) || p.targets?.length,
        ),
    ) ||
    !Array.isArray(json.accessors) ||
    json.accessors.some(
      (item: { sparse?: unknown; count: number; bufferView?: number }) =>
        item.sparse ||
        item.bufferView === undefined ||
        !Number.isSafeInteger(item.count) ||
        item.count <= 0 ||
        item.count > 1_000_000,
    )
  )
    throw new Error("Expected a self-contained, static binary glTF model.");
  const manager = new LoadingManager();
  manager.setURLModifier(() => {
    throw new Error("External data is not supported.");
  });
  const gltf = await new GLTFLoader(manager).parseAsync(bytes.buffer, "");
  const scene = gltf.scene;
  const parts = new Map<string, Object3D>();
  const names = new Map<Object3D, string>();
  const ambiguous = new Set<string>();
  scene.traverse((node) => {
    const index = gltf.parser.associations.get(node)?.nodes;
    if (index === undefined || json.nodes[index].mesh === undefined) return;
    // The loader may sanitize display names or suffix duplicates. The
    // product needs the exact stable ID it assigned to the exported node.
    const parsed = partName.safeParse(json.nodes[index].name);
    if (!parsed.success) return;
    const name = parsed.data;
    if (parts.has(name)) ambiguous.add(name);
    parts.set(name, node);
    names.set(node, name);
  });
  for (const name of ambiguous) parts.delete(name);
  return {
    scene,
    parts,
    part(hit: Object3D | null) {
      for (let node = hit; node; node = node.parent) {
        const name = names.get(node);
        if (name && parts.has(name)) return name;
      }
    },
    dispose() {
      scene.traverse((object) => {
        if (object instanceof Mesh) {
          object.geometry.dispose();
          for (const material of [object.material].flat()) material.dispose();
        }
      });
    },
  };
}
