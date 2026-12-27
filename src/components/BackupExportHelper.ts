import { save } from '@tauri-apps/plugin-dialog';
import { open as openFsFile, writeFile } from '@tauri-apps/plugin-fs';
import { AppSnapshot } from '../db/repository';
import { isTauriRuntime } from '../services/llmService';

export interface ExportBackupResult {
  status: 'saved' | 'cancelled';
  filename: string;
  path?: string;
  displayPath?: string;
  byteLength?: number;
}

export interface ExportBackupDeps {
  isTauri?: () => boolean;
  pickSavePath?: (options: {
    title?: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<string | null>;
  writeBytes?: (path: string, data: Uint8Array) => Promise<void>;
  writeBytesFallbackOpen?: (path: string, data: Uint8Array) => Promise<void>;
  browserDownload?: (filename: string, content: string) => void;
  now?: Date;
}

/**
 * 生成按本地日期命名的默认备份文件名（例如 engstudy_backup_2026-12-27.json）
 */
export function buildBackupFilename(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `engstudy_backup_${y}-${m}-${d}.json`;
}

/**
 * 原样序列化数据库快照 JSON，不做任何字段脱敏或删减
 */
export function serializeRawBackupJson(snapshot: AppSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

/**
 * 将系统返回的保存路径（尤其是 Android SAF content:// URI）格式化为更易读的展示名称
 */
export function formatSavedLocationLabel(targetPath: string, fallbackFilename: string): string {
  const raw = (targetPath || '').trim();
  if (!raw) return fallbackFilename;

  if (raw.startsWith('content://')) {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      decoded = raw;
    }
    const docIdx = decoded.lastIndexOf('/document/');
    if (docIdx >= 0) {
      const tail = decoded.slice(docIdx + '/document/'.length);
      const colonIdx = tail.indexOf(':');
      if (colonIdx >= 0 && colonIdx + 1 < tail.length) {
        return tail.slice(colonIdx + 1);
      }
      if (tail) return tail;
    }
    const lastSlash = decoded.lastIndexOf('/');
    if (lastSlash >= 0 && lastSlash + 1 < decoded.length) {
      return decoded.slice(lastSlash + 1);
    }
    return fallbackFilename;
  }

  return raw;
}

function triggerBrowserJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body?.appendChild(a);
  a.click();
  document.body?.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function defaultWriteBytesFallbackOpen(path: string, data: Uint8Array): Promise<void> {
  const handle = await openFsFile(path, {
    read: false,
    write: true,
    create: false,
    truncate: false,
  });
  try {
    let offset = 0;
    while (offset < data.byteLength) {
      const written = await handle.write(data.subarray(offset));
      if (!written || written <= 0) {
        throw new Error('写入备份文件时返回 0 字节');
      }
      offset += written;
    }
  } finally {
    await handle.close();
  }
}

/**
 * 导出完整原始数据库 JSON 备份：
 * - Android / 桌面 Tauri 环境：唤起系统原生“另存为”文件选择器（Android SAF ACTION_CREATE_DOCUMENT），
 *   由用户自选保存目录与文件名，再直接写入选定位置（含 content:// URI 兼容重试）。
 * - 普通浏览器预览环境：降级触发标准浏览器文件下载。
 */
export async function exportBackupJsonFile(
  snapshot: AppSnapshot,
  deps: ExportBackupDeps = {},
): Promise<ExportBackupResult> {
  const filename = buildBackupFilename(deps.now);
  const jsonText = serializeRawBackupJson(snapshot);
  const bytes = new TextEncoder().encode(jsonText);
  const runningInTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();

  if (runningInTauri) {
    const pickSavePath = deps.pickSavePath ?? save;
    const selectedPath = await pickSavePath({
      title: '选择备份保存位置',
      defaultPath: filename,
      filters: [{ name: 'JSON 备份文件', extensions: ['json'] }],
    });

    if (!selectedPath) {
      return {
        status: 'cancelled',
        filename,
      };
    }

    const writeBytes =
      deps.writeBytes ??
      (async (targetPath: string, data: Uint8Array) => {
        await writeFile(targetPath, data);
      });
    const fallbackOpen = deps.writeBytesFallbackOpen ?? defaultWriteBytesFallbackOpen;

    try {
      await writeBytes(selectedPath, bytes);
    } catch (firstErr) {
      if (selectedPath.startsWith('content://')) {
        await fallbackOpen(selectedPath, bytes);
      } else {
        throw firstErr;
      }
    }

    return {
      status: 'saved',
      filename,
      path: selectedPath,
      displayPath: formatSavedLocationLabel(selectedPath, filename),
      byteLength: bytes.byteLength,
    };
  }

  const downloadFn = deps.browserDownload ?? triggerBrowserJsonDownload;
  downloadFn(filename, jsonText);
  return {
    status: 'saved',
    filename,
    path: filename,
    displayPath: filename,
    byteLength: bytes.byteLength,
  };
}
