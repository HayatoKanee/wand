// The native browser tests and the Node adapter load the same two triangles.
// Reserve a full 3 MiB GLB so its base64 string is exactly the 4 MiB limit.
export function testModel() {
  const positions = [-1, -1, 0, 1, -1, 0, 0, 1, 0];
  const headerBytes = 1024;
  const data = Buffer.alloc(3 * 1024 * 1024 - headerBytes - 28);
  positions.forEach((value, i) => data.writeFloatLE(value, i * 4));
  const json = JSON.stringify({
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { mesh: 0, name: "base" },
      { mesh: 0, name: "Top piece", translation: [0, 2, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: data.length }],
    bufferViews: [{ buffer: 0, byteLength: positions.length * 4 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        type: "VEC3",
        count: 3,
        min: [-1, -1, 0],
        max: [1, 1, 0],
      },
    ],
  });
  const header = Buffer.from(json.padEnd(headerBytes));
  const words = (...values) => {
    const bytes = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => bytes.writeUInt32LE(v, i * 4));
    return bytes;
  };
  return Buffer.concat([
    words(
      0x46546c67,
      2,
      28 + header.length + data.length,
      header.length,
      0x4e4f534a,
    ),
    header,
    words(data.length, 0x004e4942),
    data,
  ]).toString("base64");
}
