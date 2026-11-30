import { AbstractEngine, Engine, WebGPUEngine } from '@babylonjs/core';

export type GraphicsBackendId = 'webgpu' | 'webgl2';

export interface StudioEngineResult {
  engine: AbstractEngine;
  backend: GraphicsBackendId;
  requested: GraphicsBackendId;
  gpuName: string;
  badgeText: string;
}

const STORAGE_KEY = 'archviz_graphics_api';

export function getPreferredGraphicsBackend(): GraphicsBackendId {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'webgl2' || saved === 'webgpu') return saved;
  } catch {
    // ignore storage errors
  }
  return 'webgpu';
}

export function setPreferredGraphicsBackend(backend: GraphicsBackendId): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, backend);
  } catch {
    // ignore storage errors
  }
}

async function detectWebGpuAdapterName(): Promise<string> {
  try {
    const gpuNav = (navigator as unknown as {
      gpu?: {
        requestAdapter?: (opts?: { powerPreference?: string }) => Promise<{
          info?: { description?: string; device?: string; vendor?: string; architecture?: string };
          requestAdapterInfo?: () => Promise<{ description?: string; device?: string; vendor?: string; architecture?: string }>;
        } | null>;
      };
    }).gpu;
    if (!gpuNav?.requestAdapter) return 'Hardware WebGPU (DX12/Vulkan)';
    const adapter = await gpuNav.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return 'Hardware WebGPU';
    const info = adapter.info || (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo() : undefined);
    const label = [info?.description || info?.device || info?.vendor || ''].filter(Boolean).join(' ').trim();
    return label ? `${label} (WebGPU)` : 'Hardware WebGPU (DX12/Vulkan)';
  } catch {
    return 'Hardware WebGPU (DX12/Vulkan)';
  }
}

/**
 * Creates the flagship Archviz Studio Pro rendering engine:
 *  - Defaults to native WebGPU (DirectX 12 / Vulkan) with 100% offline-bundled glslang & twgsl WASM
 *  - Automatically & silently falls back to Hardware WebGL2 if WebGPU is unsupported or fails init
 */
export async function createStudioEngine(canvas: HTMLCanvasElement): Promise<StudioEngineResult> {
  const requested = getPreferredGraphicsBackend();

  if (requested === 'webgpu') {
    try {
      const supported = await WebGPUEngine.IsSupportedAsync;
      if (supported) {
        const webgpu = new WebGPUEngine(canvas, {
          antialias: true,
          stencil: true,
          adaptToDeviceRatio: true,
          powerPreference: 'high-performance',
          audioEngine: false,
        });

        // 100% offline-ready local WASM compilers (works with ZERO internet in Standalone Desktop .exe!)
        await webgpu.initAsync(
          {
            jsPath: '/assets/webgpu/glslang.js',
            wasmPath: '/assets/webgpu/glslang.wasm',
          },
          {
            jsPath: '/assets/webgpu/twgsl.js',
            wasmPath: '/assets/webgpu/twgsl.wasm',
          }
        );

        const gpuName = await detectWebGpuAdapterName();
        console.log(`[Archviz Engine] Initialized native WebGPU: ${gpuName}`);
        return {
          engine: webgpu,
          backend: 'webgpu',
          requested,
          gpuName,
          badgeText: '⚡ WEBGPU',
        };
      }
    } catch (err) {
      console.warn('[Archviz Engine] WebGPU init failed — falling back seamlessly to WebGL2:', err);
    }
  }

  // Rock-solid Hardware WebGL2 fallback (or user-selected Compatibility mode)
  const webgl = new Engine(canvas, true, {
    preserveDrawingBuffer: true,
    stencil: true,
    powerPreference: 'high-performance',
    antialias: true,
  });
  const glInfo = webgl.getGlInfo();
  const gpuName = (glInfo?.renderer || 'Hardware GPU')
    .replace(/^ANGLE \(([^,]+),\s*/i, '')
    .replace(/ Direct3D11.*$/i, '');
  console.log(`[Archviz Engine] Initialized Hardware WebGL2: ${gpuName}`);
  return {
    engine: webgl,
    backend: 'webgl2',
    requested,
    gpuName,
    badgeText: 'WEBGL2',
  };
}
