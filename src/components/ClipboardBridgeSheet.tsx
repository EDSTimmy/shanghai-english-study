import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, ClipboardCopy, ClipboardPaste } from 'lucide-react';
import appIconUrl from '../assets/app-icon.png';
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { ClipboardTaskPacket, formatErrorMessage, isTauriRuntime } from '../services/llmService';
import { M3RippleLayer, useM3Ripple } from './M3Ripple';
import { M3ModalBottomSheet } from './PrismUI';

interface ClipboardBridgeSheetProps {
  open: boolean;
  packet: ClipboardTaskPacket | null;
  onClose: () => void;
  onSubmitJsonText: (rawText: string) => Promise<void>;
}

export const ClipboardBridgeSheet: React.FC<ClipboardBridgeSheetProps> = ({
  open,
  packet,
  onClose,
  onSubmitJsonText,
}) => {
  const [copied, setCopied] = useState(false);
  const [rawInput, setRawInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [cachedPacket, setCachedPacket] = useState<ClipboardTaskPacket | null>(packet);

  const copyRipple = useM3Ripple();
  const pasteRipple = useM3Ripple();
  const cancelRipple = useM3Ripple();
  const confirmRipple = useM3Ripple();

  useEffect(() => {
    if (packet) setCachedPacket(packet);
  }, [packet]);

  const activePacket = packet ?? cachedPacket;
  if (!activePacket) return null;

  const handleCopyPrompt = async () => {
    try {
      if (isTauriRuntime()) {
        await writeText(activePacket.promptText);
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(activePacket.promptText);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setErrorMsg(`写入剪贴板失败: ${formatErrorMessage(e)}`);
    }
  };

  const handlePasteFromClipboard = async () => {
    setErrorMsg('');
    try {
      let text = '';
      if (isTauriRuntime()) {
        text = await readText();
      } else if (navigator.clipboard) {
        text = await navigator.clipboard.readText();
      }
      if (!text.trim()) {
        setErrorMsg('剪贴板为空，请先在 AI 应用中复制完整 JSON 回复。');
        return;
      }
      setRawInput(text);
    } catch (e) {
      setErrorMsg(`读取剪贴板失败，可直接在下方输入框长按粘贴: ${formatErrorMessage(e)}`);
    }
  };

  const handleConfirm = async () => {
    if (!rawInput.trim()) {
      setErrorMsg('请先粘贴 AI 返回的 JSON 回复内容。');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      await onSubmitJsonText(rawInput);
      setRawInput('');
      onClose();
    } catch (e) {
      setErrorMsg(formatErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <M3ModalBottomSheet
      open={open && Boolean(packet)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={activePacket.title}
      maxWidthClass="sm:max-w-2xl"
    >
      <div className="space-y-4 text-sm">
        <div className="flex items-center gap-3 px-1">
          <img
            src={appIconUrl}
            alt="沪英研习"
            className="w-10 h-10 rounded-[12px] shrink-0 object-cover"
          />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-onSurface">半自动剪贴板桥接</div>
            <div className="text-[12px] text-onSurfaceVariant">零费用且无需配置密钥</div>
          </div>
        </div>

        <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold text-[13px] text-primary">
              第 1 步：复制任务提示词并发送给 AI
            </span>
            <button
              type="button"
              onPointerDown={copyRipple.onPointerDown}
              onClick={handleCopyPrompt}
              className="min-h-[40px] px-4 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5 m3-state shrink-0"
            >
              <M3RippleLayer ripples={copyRipple.ripples} />
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {copied ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />}
                {copied ? '已复制' : '一键复制 Prompt'}
              </span>
            </button>
          </div>
          <p className="text-[12px] text-onSurfaceVariant leading-relaxed">
            {activePacket.attachmentHint}
          </p>
          <pre className="max-h-28 overflow-y-auto rounded-[16px] bg-surfaceContainerHigh p-3 text-[11px] text-onSurfaceVariant whitespace-pre-wrap break-all m3-selectable">
            {activePacket.promptText}
          </pre>
        </div>

        <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold text-[13px] text-primary">
              第 2 步：把 AI 返回的 JSON 粘贴回这里
            </span>
            <button
              type="button"
              onPointerDown={pasteRipple.onPointerDown}
              onClick={handlePasteFromClipboard}
              className="min-h-[40px] px-4 rounded-full bg-secondaryContainer text-onSecondaryContainer text-[13px] font-semibold inline-flex items-center gap-1.5 m3-state shrink-0"
            >
              <M3RippleLayer ripples={pasteRipple.ripples} />
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <ClipboardPaste className="w-4 h-4" /> 读取剪贴板
              </span>
            </button>
          </div>
          <textarea
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            rows={5}
            placeholder="把 AI 回复整段（包含 ```json ... ``` 也没关系）粘贴到这里，系统会自动提取并修正转义字符..."
            className="w-full rounded-[16px] bg-surfaceContainerHigh p-3.5 text-xs font-mono text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {errorMsg && (
          <div className="rounded-[16px] bg-errorContainer text-onErrorContainer p-3.5 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-1">
          <button
            type="button"
            onPointerDown={cancelRipple.onPointerDown}
            onClick={() => !busy && onClose()}
            className="min-h-[48px] px-5 rounded-full bg-surfaceContainerHigh text-onSurface text-sm font-medium m3-state"
          >
            <M3RippleLayer ripples={cancelRipple.ripples} />
            <span className="relative z-10">取消</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onPointerDown={confirmRipple.onPointerDown}
            onClick={handleConfirm}
            className="min-h-[48px] px-6 rounded-full bg-primary text-onPrimary text-sm font-semibold disabled:opacity-50 m3-state"
          >
            <M3RippleLayer ripples={confirmRipple.ripples} />
            <span className="relative z-10">
              {busy ? '正在校验与入库...' : '解析并写入本地库'}
            </span>
          </button>
        </div>
      </div>
    </M3ModalBottomSheet>
  );
};
