import { useRef } from 'react';
import { Download, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { AppState, UserRoutineSettings } from '../types/schedule';
import { formatDurationZh, formatMinutes } from '../utils/date';

interface SettingsModalProps {
  state: AppState;
  onUpdateSettings: (updater: (prev: UserRoutineSettings) => UserRoutineSettings) => void;
  onImportJson: (jsonStr: string) => boolean;
  onClearDemoContent: () => void;
  onResetToDemo: () => void;
  onClose: () => void;
}

export function SettingsModal({
  state,
  onUpdateSettings,
  onImportJson,
  onClearDemoContent,
  onResetToDemo,
  onClose,
}: SettingsModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { settings } = state;

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-optimizer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const ok = onImportJson(reader.result);
        if (ok) onClose();
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-base">作息边界与运筹学求解器参数</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm">
          {/* Routine Boundaries */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              夜猫子作息与早课保护
            </h4>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>没早课时，最早允许开始看书的时间</span>
                <span className="tabular-nums font-bold text-blue-700">
                  {formatMinutes(settings.noMorningClassStartMin)}
                </span>
              </div>
              <input
                type="range"
                min={570}
                max={900}
                step={30}
                value={settings.noMorningClassStartMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    noMorningClassStartMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-blue-600 mt-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>每晚最晚学习截止（凌晨 01:30 睡觉）</span>
                <span className="tabular-nums font-bold text-indigo-700">
                  {formatMinutes(settings.latestStudyMin, true)}
                </span>
              </div>
              <input
                type="range"
                min={1380}
                max={1530}
                step={15}
                value={settings.latestStudyMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    latestStudyMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-indigo-600 mt-1"
              />
            </div>

            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/70">
              <div className="text-xs">
                <div className="font-semibold text-slate-800">
                  周末固定外出锁定（周六 19:30 ~ 周日 19:00）
                </div>
                <div className="text-slate-500 mt-0.5">
                  开启后系统绝不在周六晚至周日傍晚排入任何学习
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.weekendLockout.enabled}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    weekendLockout: { ...prev.weekendLockout, enabled: e.target.checked },
                  }))
                }
                className="w-4 h-4 accent-blue-600"
              />
            </label>
          </div>

          {/* OR Objective Parameters */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              防抱佛脚平滑与疲劳缓冲参数
            </h4>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>单日舒适自由学习上限（超出触发平滑惩罚）</span>
                <span className="tabular-nums font-bold">
                  {formatDurationZh(settings.comfortableDailyFreeStudyMin)}
                </span>
              </div>
              <input
                type="range"
                min={90}
                max={270}
                step={15}
                value={settings.comfortableDailyFreeStudyMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    comfortableDailyFreeStudyMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-blue-600 mt-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>每次专心学习最小连续块长（防碎片）</span>
                <span className="tabular-nums font-bold">{settings.minSessionChunkMin} 分钟</span>
              </div>
              <input
                type="range"
                min={30}
                max={90}
                step={15}
                value={settings.minSessionChunkMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    minSessionChunkMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-blue-600 mt-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>Subway 下班后回血缓冲时间</span>
                <span className="tabular-nums font-bold">{settings.postSubwayRecoveryMin} 分钟</span>
              </div>
              <input
                type="range"
                min={15}
                max={90}
                step={15}
                value={settings.postSubwayRecoveryMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    postSubwayRecoveryMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-blue-600 mt-1"
              />
            </div>
          </div>

          {/* Data Backup & Reset */}
          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              跨设备同步备份与示例清理
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                导出 JSON 备份
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                导入 JSON 恢复
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClearDemoContent();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                清空示例，开始全新学期
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetToDemo();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                恢复默认演示数据
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
