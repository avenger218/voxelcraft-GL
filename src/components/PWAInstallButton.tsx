import { useState } from 'react';
import { Download, MonitorDown, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install Offline App</span>
      </button>
    );
  }

  return (
    <>
      <button
        onClick={() => setShowGuide(true)}
        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
      >
        <MonitorDown className="w-3.5 h-3.5 text-amber-400" />
        <span>Offline Windows App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Offline Windows Play Guide"
        >
          <div className="w-full max-w-md bg-zinc-900 border border-white/15 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-100">
                {isIOS ? 'Install for Offline Play (iOS)' : 'Install for Offline Windows Play'}
              </h3>
              <button
                onClick={() => setShowGuide(false)}
                className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg hover:bg-white/10 transition-colors"
                aria-label="Close guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-zinc-300 space-y-2 list-decimal list-inside">
                <li>Tap the Share icon in the Safari toolbar.</li>
                <li>Choose Add to Home Screen to launch offline anytime.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
                <p>
                  All engine shaders, textures, and terrain generators are cached locally by the Service Worker for full offline play.
                </p>
                <div className="bg-zinc-950 border border-white/10 rounded-lg p-3 space-y-1.5">
                  <div className="font-medium text-zinc-100">Option 1: Windows Desktop App (Edge / Chrome)</div>
                  <p className="text-zinc-400">
                    Open this app directly in its own browser tab and click the Install App icon in the address bar (or Menu &rarr; Apps &rarr; Install VoxelCraft GL).
                  </p>
                </div>
                <div className="bg-zinc-950 border border-white/10 rounded-lg p-3 space-y-1.5">
                  <div className="font-medium text-zinc-100">Option 2: Native Windows .exe (C++17 / OpenGL 3.3)</div>
                  <p className="text-zinc-400">
                    Open C++ Source &rarr; Download Windows C++ Project (.zip) and run <code className="font-mono text-amber-300">build_windows.bat</code> to compile a standalone offline Windows executable.
                  </p>
                </div>
              </div>
            )}

            <button
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-medium text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="pointer-events-none fixed top-16 left-4 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/90 text-zinc-950 text-xs font-medium shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Running from local cache</span>
    </div>
  );
}
