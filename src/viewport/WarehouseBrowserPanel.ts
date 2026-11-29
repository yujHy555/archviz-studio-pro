export interface WarehouseModelEntry {
  id: string;
  name: string;
  categories: string[];
  tags: string[];
  thumb: string;
}

/**
 * Live 3D Warehouse Browser Panel inside the CAD Viewport Tab:
 * - Browses 300+ real CC0 Archviz 3D models live from Poly Haven's open API
 * - Supports live search, category filtering, Drag-and-Drop directly into the 3D Viewport,
 *   and 1-click live 3D Ghost Surface Placement!
 */
export class WarehouseBrowserPanel {
  private container: HTMLElement;
  private gridEl: HTMLElement;
  private searchEl: HTMLInputElement;
  private statusEl: HTMLElement;
  private items: WarehouseModelEntry[] = [];
  private activeCat = 'All';
  private loaded = false;
  private fileUrlCache = new Map<string, { rootUrl: string; fileName: string }>();

  public onSelectModel?: (entry: WarehouseModelEntry, rootUrl: string, fileName: string) => void;
  public onDragStartModel?: (entry: WarehouseModelEntry) => void;
  public onDragEndModel?: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.gridEl = container.querySelector('#warehouseGrid') as HTMLElement;
    this.searchEl = container.querySelector('#warehouseSearch') as HTMLInputElement;
    this.statusEl = container.querySelector('#warehouseStatus') as HTMLElement;

    this.searchEl?.addEventListener('input', () => this.renderGrid());
    container.querySelectorAll<HTMLButtonElement>('.wh-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.wh-cat-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeCat = btn.dataset.whcat || 'All';
        this.renderGrid();
      });
    });
  }

  public async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (this.statusEl) this.statusEl.textContent = 'Loading 300+ CC0 Archviz models from live 3D Warehouse...';
    try {
      const resp = await fetch('https://api.polyhaven.com/assets?t=models');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as Record<
        string,
        { name?: string; categories?: string[]; tags?: string[] }
      >;

      this.items = Object.entries(data)
        .map(([id, meta]) => ({
          id,
          name: meta.name || id.replace(/_/g, ' '),
          categories: (meta.categories || []).map((c) => c.toLowerCase()),
          tags: (meta.tags || []).map((t) => t.toLowerCase()),
          thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256`,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      this.loaded = true;
      if (this.statusEl) {
        this.statusEl.textContent = `${this.items.length} Live CC0 Archviz Models • Drag into 3D View or Click to Place!`;
      }
      this.renderGrid();
    } catch (err) {
      console.warn('[WarehouseBrowserPanel] Could not fetch catalog:', err);
      if (this.statusEl) {
        this.statusEl.textContent = 'Offline — Use Models tab or + Import Mesh for local .GLB/.OBJ files.';
      }
    }
  }

  public async resolveGltfUrl(
    modelId: string
  ): Promise<{ rootUrl: string; fileName: string; totalBytes?: number } | null> {
    if (this.fileUrlCache.has(modelId)) return this.fileUrlCache.get(modelId)!;
    try {
      const resp = await fetch(`https://api.polyhaven.com/files/${modelId}`);
      if (!resp.ok) return null;
      const data = await resp.json();
      const gltfInfo = data?.gltf?.['1k']?.gltf || data?.gltf?.['2k']?.gltf || data?.gltf?.['4k']?.gltf;
      const gltfUrl: string | undefined = gltfInfo?.url;
      if (!gltfUrl) return null;

      // Fetch the lightweight .gltf JSON and rewrite relative .bin & texture URIs to Poly Haven's
      // exact CORS-enabled CDN URLs from gltfInfo.include (fixes 404 on relative textures/... paths!).
      const gltfResp = await fetch(gltfUrl);
      if (!gltfResp.ok) return null;
      const gltfJson = (await gltfResp.json()) as {
        buffers?: Array<{ uri?: string }>;
        images?: Array<{ uri?: string }>;
      };

      const includeMap: Record<string, { url?: string; size?: number }> = gltfInfo.include || {};
      const baseDir = gltfUrl.slice(0, gltfUrl.lastIndexOf('/') + 1);
      let totalBytes = 0;

      const lookupUrl = (relUri: string): string => {
        if (/^https?:\/\//i.test(relUri) || relUri.startsWith('data:')) return relUri;
        const direct = includeMap[relUri];
        if (direct?.url) {
          totalBytes += direct.size || 0;
          return direct.url;
        }
        // Fallback match by basename in case of path separator / casing differences
        const baseName = relUri.split('/').pop()?.toLowerCase() || '';
        for (const [k, v] of Object.entries(includeMap)) {
          if (k.toLowerCase() === relUri.toLowerCase() || (k.split('/').pop()?.toLowerCase() === baseName && v?.url)) {
            totalBytes += v.size || 0;
            return v.url!;
          }
        }
        return baseDir + relUri;
      };

      if (Array.isArray(gltfJson.buffers)) {
        for (const b of gltfJson.buffers) {
          if (b.uri) b.uri = lookupUrl(b.uri);
        }
      }
      if (Array.isArray(gltfJson.images)) {
        for (const img of gltfJson.images) {
          if (img.uri) img.uri = lookupUrl(img.uri);
        }
      }

      const blob = new Blob([JSON.stringify(gltfJson)], { type: 'model/gltf+json' });
      const blobUrl = URL.createObjectURL(blob);
      const resolved = { rootUrl: '', fileName: blobUrl, totalBytes };
      this.fileUrlCache.set(modelId, resolved);
      return resolved;
    } catch (err) {
      console.warn(`[WarehouseBrowserPanel] resolveGltfUrl failed for ${modelId}:`, err);
      return null;
    }
  }

  private renderGrid(): void {
    if (!this.gridEl) return;
    const q = (this.searchEl?.value || '').trim().toLowerCase();
    const cat = this.activeCat.toLowerCase();

    const matches = this.items.filter((it) => {
      const catOk =
        cat === 'all' ||
        it.categories.some((c) => c.includes(cat)) ||
        it.tags.some((t) => t.includes(cat));
      if (!catOk) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.id.toLowerCase().includes(q) ||
        it.tags.some((t) => t.includes(q)) ||
        it.categories.some((c) => c.includes(q))
      );
    });

    this.gridEl.innerHTML = '';
    const slice = matches.slice(0, 72);
    for (const entry of slice) {
      const card = document.createElement('div');
      card.className = 'wh-card';
      card.draggable = true;
      const primaryCat = entry.categories.find((c) => !c.startsWith('collection')) || 'archviz';
      card.innerHTML = `
        <div class="wh-thumb" style="background-image: url('${entry.thumb}');">
          <span class="asset-cat">${primaryCat}</span>
        </div>
        <div class="wh-meta">
          <div class="wh-title" title="${entry.name}">${entry.name}</div>
          <span class="wh-add-tag">+ Place</span>
        </div>
      `;

      card.addEventListener('dragstart', (e) => {
        const payload = {
          type: 'warehouse',
          id: entry.id,
          name: entry.name,
          thumb: entry.thumb,
          category: primaryCat,
        };
        const str = JSON.stringify(payload);
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('application/x-archviz', str);
          e.dataTransfer.setData('text/plain', str);
          const blank = document.createElement('canvas');
          blank.width = 1;
          blank.height = 1;
          e.dataTransfer.setDragImage(blank, 0, 0);
        }
        this.onDragStartModel?.(entry);
      });

      card.addEventListener('dragend', () => {
        this.onDragEndModel?.();
      });

      card.addEventListener('click', async () => {
        const tag = card.querySelector('.wh-add-tag');
        if (tag) tag.textContent = 'Loading...';
        const resolved = await this.resolveGltfUrl(entry.id);
        if (tag) tag.textContent = '+ Place';
        if (resolved) {
          this.onSelectModel?.(entry, resolved.rootUrl, resolved.fileName);
        }
      });

      this.gridEl.appendChild(card);
    }

    if (matches.length === 0 && this.loaded) {
      this.gridEl.innerHTML = `<div class="wh-empty">No models matching "${q}" — try "chair", "lamp", "plant", "table", "stove", or "cabinet".</div>`;
    }
    void this.container;
  }
}
