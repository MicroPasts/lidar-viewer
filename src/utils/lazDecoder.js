/**
 * Built-in LAZ / COPC WASM decompression powered by `laz-perf`.
 * Lazily initializes the ~214 KB WebAssembly module only when a compressed
 * `.laz`, `.copc.laz`, or EPT `laszip` payload is opened.
 */

import createLazPerf from 'laz-perf/lib/web/laz-perf.js';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';

let lazPerfPromise = null;

function decodeDataUriToUint8Array(uri) {
  const commaIdx = uri.indexOf(',');
  if (commaIdx < 0) return null;
  const b64 = uri.slice(commaIdx + 1);
  if (typeof atob === 'function') {
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return bytes;
  }
  return null;
}

/**
 * Lazily load and cache the Emscripten `laz-perf` WASM module.
 * @param {{ wasmBinary?: Uint8Array, wasmUrl?: string }} [override]
 */
export async function getLazPerf(override = {}) {
  if (override?.wasmBinary || override?.wasmUrl) {
    const config = {};
    if (override.wasmBinary) config.wasmBinary = override.wasmBinary;
    else if (override.wasmUrl) config.locateFile = () => override.wasmUrl;
    return createLazPerf(config);
  }

  if (!lazPerfPromise) {
    lazPerfPromise = (async () => {
      const moduleConfig = {};

      if (typeof lazPerfWasmUrl === 'string' && lazPerfWasmUrl.startsWith('data:')) {
        const binary = decodeDataUriToUint8Array(lazPerfWasmUrl);
        if (binary) {
          moduleConfig.wasmBinary = binary;
        } else {
          moduleConfig.locateFile = () => lazPerfWasmUrl;
        }
      } else if (typeof lazPerfWasmUrl === 'string' && lazPerfWasmUrl.length > 0) {
        moduleConfig.locateFile = () => lazPerfWasmUrl;
      }

      return createLazPerf(moduleConfig);
    })().catch((err) => {
      lazPerfPromise = null;
      throw err;
    });
  }
  return lazPerfPromise;
}

/**
 * Decompress a `.laz` or `.copc.laz` ArrayBuffer using `laz-perf` WASM
 * into unpacked typed arrays ready for RTC normalization and GPU upload.
 */
export async function decompressLazPoints(arrayBuffer, header, options = {}) {
  const { maxPoints = 2500000 } = options;
  const lazPerf = await getLazPerf();

  const byteLength = arrayBuffer.byteLength;
  const dataPtr = lazPerf._malloc(byteLength);
  if (!dataPtr) {
    throw new Error(
      `Failed to allocate ${(byteLength / (1024 * 1024)).toFixed(1)} MB in WASM heap for LAZ file.`
    );
  }

  let laszip = null;
  let pointPtr = 0;

  try {
    lazPerf.HEAPU8.set(new Uint8Array(arrayBuffer), dataPtr);
    laszip = new lazPerf.LASZip();
    laszip.open(dataPtr, byteLength);

    const totalPoints = laszip.getCount() || header.pointCount;
    const recLen = laszip.getPointLength() || header.pointDataRecordLength;
    const fmt = laszip.getPointFormat() & 0x3f;

    if (totalPoints <= 0) {
      throw new Error('LAZ file contains 0 point records.');
    }

    pointPtr = lazPerf._malloc(recLen);
    if (!pointPtr) {
      throw new Error('Failed to allocate LAZ point record scratch buffer in WASM.');
    }

    const stride = totalPoints > maxPoints ? Math.ceil(totalPoints / maxPoints) : 1;
    const outCap = Math.ceil(totalPoints / stride);

    // Double-precision RTC center derived from LAS header bounds
    const rtcOffset = [
      (header.min[0] + header.max[0]) * 0.5,
      (header.min[1] + header.max[1]) * 0.5,
      (header.min[2] + header.max[2]) * 0.5,
    ];

    const positions = new Float32Array(outCap * 3);
    const colors = new Uint8Array(outCap * 3);
    const rawIntensities = new Uint16Array(outCap);
    const classifications = new Uint8Array(outCap);
    const returns = new Uint8Array(outCap);

    const isFormat6Plus = fmt >= 6;
    const rgbOffset =
      fmt === 2 ? 20 : fmt === 3 || fmt === 5 ? 28 : fmt === 7 || fmt === 8 || fmt === 10 ? 30 : -1;
    const hasRGB = rgbOffset >= 0 && rgbOffset + 6 <= recLen;

    const scaleX = header.scale[0];
    const scaleY = header.scale[1];
    const scaleZ = header.scale[2];
    const offX = header.offset[0];
    const offY = header.offset[1];
    const offZ = header.offset[2];
    const rtcX = rtcOffset[0];
    const rtcY = rtcOffset[1];
    const rtcZ = rtcOffset[2];

    let heapBuffer = lazPerf.HEAPU8.buffer;
    let pointView = new DataView(heapBuffer, pointPtr, recLen);

    let maxInt = 1;
    let actual = 0;
    const classCounts = {};
    const returnCounts = {};

    for (let i = 0; i < totalPoints; i++) {
      laszip.getPoint(pointPtr);

      if (stride > 1 && i % stride !== 0) continue;

      // Guard against WASM heap growth detaching the DataView buffer
      if (lazPerf.HEAPU8.buffer !== heapBuffer) {
        heapBuffer = lazPerf.HEAPU8.buffer;
        pointView = new DataView(heapBuffer, pointPtr, recLen);
      }

      const xi = pointView.getInt32(0, true);
      const yi = pointView.getInt32(4, true);
      const zi = pointView.getInt32(8, true);

      positions[actual * 3] = xi * scaleX + offX - rtcX;
      positions[actual * 3 + 1] = yi * scaleY + offY - rtcY;
      positions[actual * 3 + 2] = zi * scaleZ + offZ - rtcZ;

      const intensityRaw = pointView.getUint16(12, true);
      rawIntensities[actual] = intensityRaw;
      if (intensityRaw > maxInt) maxInt = intensityRaw;

      let returnNum = 1;
      let numReturns = 1;
      let clsCode = 0;

      if (isFormat6Plus) {
        const retByte = pointView.getUint8(14);
        returnNum = retByte & 0x0f;
        numReturns = (retByte >> 4) & 0x0f;
        clsCode = pointView.getUint8(16) & 0x1f;
      } else {
        const retByte = pointView.getUint8(14);
        returnNum = retByte & 0x07;
        numReturns = (retByte >> 3) & 0x07;
        clsCode = pointView.getUint8(15) & 0x1f;
      }

      classifications[actual] = clsCode;
      returns[actual] = ((returnNum & 0x0f) << 4) | (numReturns & 0x0f);
      classCounts[clsCode] = (classCounts[clsCode] || 0) + 1;
      if (returnNum > 0) returnCounts[returnNum] = (returnCounts[returnNum] || 0) + 1;

      if (hasRGB) {
        const r16 = pointView.getUint16(rgbOffset, true);
        const g16 = pointView.getUint16(rgbOffset + 2, true);
        const b16 = pointView.getUint16(rgbOffset + 4, true);
        const shift = r16 > 255 || g16 > 255 || b16 > 255 ? 8 : 0;
        colors[actual * 3] = (r16 >> shift) & 0xff;
        colors[actual * 3 + 1] = (g16 >> shift) & 0xff;
        colors[actual * 3 + 2] = (b16 >> shift) & 0xff;
      } else {
        colors[actual * 3] = 180;
        colors[actual * 3 + 1] = 186;
        colors[actual * 3 + 2] = 194;
      }

      actual++;
    }

    // Preserve exact physical LAS uint16 reflectance scale (1/65535) so multi-tile mosaics
    // and split_laz.py chunks never darken when one tile contains a 65535 retroreflector spike.
    const intensities = new Float32Array(actual);
    const invUint16 = 1 / 65535;
    for (let i = 0; i < actual; i++) {
      intensities[i] = rawIntensities[i] * invUint16;
    }

    return {
      positions: new Float32Array(positions.subarray(0, actual * 3)),
      colors: new Uint8Array(colors.subarray(0, actual * 3)),
      intensities,
      classifications: new Uint8Array(classifications.subarray(0, actual)),
      returns: new Uint8Array(returns.subarray(0, actual)),
      pointCount: actual,
      sourcePointCount: totalPoints,
      subsampledStride: stride,
      rtcOffset,
      hasRGB,
      hasIntensity: maxInt > 1,
      classCounts,
      returnCounts,
      pointFormat: fmt,
      pointRecordLength: recLen,
    };
  } finally {
    if (laszip) {
      try {
        laszip.delete();
      } catch {
        // ignore cleanup error
      }
    }
    if (pointPtr) lazPerf._free(pointPtr);
    if (dataPtr) lazPerf._free(dataPtr);
  }
}
